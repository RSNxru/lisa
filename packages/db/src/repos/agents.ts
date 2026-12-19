import { createHash } from 'node:crypto';
import { and, desc, eq, max, sql } from 'drizzle-orm';
import type { AgentConfig } from '@lisa/domain';
import type { Database, DbOrTx } from '../client';
import { agents, agentVersions } from '../schema';

export type AgentRow = typeof agents.$inferSelect;
export type AgentVersionRow = typeof agentVersions.$inferSelect;

/** JSON canónico (claves ordenadas) para que el hash de una config sea estable. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function configHash(config: AgentConfig): string {
  return createHash('sha256').update(canonicalJson(config)).digest('hex');
}

export async function listAgents(
  db: DbOrTx,
  workspaceId: string,
  opts: { includeArchived?: boolean } = {},
) {
  const where = opts.includeArchived
    ? eq(agents.workspaceId, workspaceId)
    : and(eq(agents.workspaceId, workspaceId), eq(agents.status, 'active'));
  return db
    .select({
      agent: agents,
      publishedVersion: agentVersions.version,
      publishedAt: agentVersions.publishedAt,
      publishedSha: agentVersions.configSha256,
    })
    .from(agents)
    .leftJoin(
      agentVersions,
      and(
        eq(agentVersions.workspaceId, agents.workspaceId),
        eq(agentVersions.id, agents.publishedVersionId),
      ),
    )
    .where(where)
    .orderBy(desc(agents.updatedAt));
}

export async function getAgent(db: DbOrTx, workspaceId: string, agentId: string) {
  const rows = await db
    .select()
    .from(agents)
    .where(and(eq(agents.workspaceId, workspaceId), eq(agents.id, agentId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function createAgent(
  db: DbOrTx,
  input: { workspaceId: string; slug: string; config: AgentConfig; userId: string },
) {
  const [row] = await db
    .insert(agents)
    .values({
      workspaceId: input.workspaceId,
      slug: input.slug,
      name: input.config.profile.name,
      draftConfig: input.config,
      createdBy: input.userId,
      updatedBy: input.userId,
    })
    .returning();
  return row!;
}

/**
 * Actualiza el borrador si `expectedRevision` coincide (concurrencia optimista).
 * Devuelve null si otra edición llegó antes → el cliente debe recargar.
 */
export async function updateDraft(
  db: DbOrTx,
  input: {
    workspaceId: string;
    agentId: string;
    expectedRevision: number;
    config: AgentConfig;
    userId: string;
  },
) {
  const [row] = await db
    .update(agents)
    .set({
      draftConfig: input.config,
      name: input.config.profile.name,
      draftRevision: sql`${agents.draftRevision} + 1`,
      updatedBy: input.userId,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(agents.workspaceId, input.workspaceId),
        eq(agents.id, input.agentId),
        eq(agents.draftRevision, input.expectedRevision),
      ),
    )
    .returning();
  return row ?? null;
}

export async function setAgentStatus(
  db: DbOrTx,
  workspaceId: string,
  agentId: string,
  status: 'active' | 'archived',
  userId: string,
) {
  const [row] = await db
    .update(agents)
    .set({
      status,
      archivedAt: status === 'archived' ? new Date() : null,
      updatedBy: userId,
      updatedAt: new Date(),
    })
    .where(and(eq(agents.workspaceId, workspaceId), eq(agents.id, agentId)))
    .returning();
  return row ?? null;
}

/**
 * Publicación atómica: crea una versión inmutable con el borrador actual y la
 * marca como publicada en una única transacción. Si el borrador es idéntico a la
 * versión publicada no se crea una versión nueva.
 */
export async function publishAgent(
  db: Database,
  input: {
    workspaceId: string;
    agentId: string;
    expectedRevision: number;
    userId: string;
    note: string | null;
  },
): Promise<
  | { ok: true; version: AgentVersionRow; created: boolean }
  | { ok: false; reason: 'not_found' | 'revision_conflict' }
> {
  return db.transaction(async (tx) => {
    const locked = await tx
      .select()
      .from(agents)
      .where(and(eq(agents.workspaceId, input.workspaceId), eq(agents.id, input.agentId)))
      .for('update')
      .limit(1);
    const agent = locked[0];
    if (!agent) return { ok: false, reason: 'not_found' } as const;
    if (agent.draftRevision !== input.expectedRevision) {
      return { ok: false, reason: 'revision_conflict' } as const;
    }
    const sha = configHash(agent.draftConfig);

    if (agent.publishedVersionId) {
      const current = await tx
        .select()
        .from(agentVersions)
        .where(
          and(
            eq(agentVersions.workspaceId, input.workspaceId),
            eq(agentVersions.id, agent.publishedVersionId),
          ),
        )
        .limit(1);
      if (current[0] && current[0].configSha256 === sha) {
        return { ok: true, version: current[0], created: false } as const;
      }
    }

    const [{ maxVersion } = { maxVersion: 0 }] = await tx
      .select({ maxVersion: max(agentVersions.version) })
      .from(agentVersions)
      .where(eq(agentVersions.agentId, agent.id));

    const [version] = await tx
      .insert(agentVersions)
      .values({
        workspaceId: input.workspaceId,
        agentId: agent.id,
        version: (maxVersion ?? 0) + 1,
        config: agent.draftConfig,
        configSha256: sha,
        note: input.note,
        publishedBy: input.userId,
      })
      .returning();

    await tx
      .update(agents)
      .set({ publishedVersionId: version!.id, updatedAt: new Date(), updatedBy: input.userId })
      .where(eq(agents.id, agent.id));

    return { ok: true, version: version!, created: true } as const;
  });
}

/** Rollback: vuelve a publicar una versión anterior (no crea una versión nueva). */
export async function activateVersion(
  db: DbOrTx,
  input: { workspaceId: string; agentId: string; versionId: string; userId: string },
) {
  const v = await getVersion(db, input.workspaceId, input.versionId);
  if (!v || v.agentId !== input.agentId) return null;
  await db
    .update(agents)
    .set({ publishedVersionId: v.id, updatedAt: new Date(), updatedBy: input.userId })
    .where(and(eq(agents.workspaceId, input.workspaceId), eq(agents.id, input.agentId)));
  return v;
}

export async function listVersions(db: DbOrTx, workspaceId: string, agentId: string) {
  return db
    .select({
      id: agentVersions.id,
      version: agentVersions.version,
      configSha256: agentVersions.configSha256,
      note: agentVersions.note,
      publishedBy: agentVersions.publishedBy,
      publishedAt: agentVersions.publishedAt,
    })
    .from(agentVersions)
    .where(and(eq(agentVersions.workspaceId, workspaceId), eq(agentVersions.agentId, agentId)))
    .orderBy(desc(agentVersions.version));
}

export async function getVersion(db: DbOrTx, workspaceId: string, versionId: string) {
  const rows = await db
    .select()
    .from(agentVersions)
    .where(and(eq(agentVersions.workspaceId, workspaceId), eq(agentVersions.id, versionId)))
    .limit(1);
  return rows[0] ?? null;
}
