import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, sql } from 'drizzle-orm';
import type { RunErrorCode, RunEventType, RunStatus } from '@lisa/domain';
import type { DbOrTx } from '../client';
import { agents, runEvents, runs, usageEvents } from '../schema';
import type { ModelPricing } from '../schema';

export type RunRow = typeof runs.$inferSelect;
export type RunEventRow = typeof runEvents.$inferSelect;

// ───────────── lectura con alcance de workspace + propietario ─────────────

export async function getRun(db: DbOrTx, workspaceId: string, runId: string) {
  const rows = await db
    .select()
    .from(runs)
    .where(and(eq(runs.workspaceId, workspaceId), eq(runs.id, runId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function listRuns(
  db: DbOrTx,
  input: {
    workspaceId: string;
    createdBy?: string;
    status?: RunStatus;
    agentId?: string;
    limit: number;
    before?: Date;
  },
) {
  const conds = [eq(runs.workspaceId, input.workspaceId)];
  if (input.createdBy) conds.push(eq(runs.createdBy, input.createdBy));
  if (input.status) conds.push(eq(runs.status, input.status));
  if (input.agentId) conds.push(eq(runs.agentId, input.agentId));
  if (input.before) conds.push(lt(runs.createdAt, input.before));
  return db
    .select({
      run: runs,
      agentName: agents.name,
      inputTokens: usageEvents.inputTokens,
      outputTokens: usageEvents.outputTokens,
      tokenSource: usageEvents.tokenSource,
      latencyMs: usageEvents.latencyMs,
      costUsd: usageEvents.costUsd,
    })
    .from(runs)
    .innerJoin(agents, and(eq(agents.workspaceId, runs.workspaceId), eq(agents.id, runs.agentId)))
    .leftJoin(usageEvents, eq(usageEvents.runId, runs.id))
    .where(and(...conds))
    .orderBy(desc(runs.createdAt))
    .limit(input.limit);
}

export async function listEventsAfter(
  db: DbOrTx,
  workspaceId: string,
  runId: string,
  afterSeq: number,
) {
  return db
    .select()
    .from(runEvents)
    .where(
      and(
        eq(runEvents.workspaceId, workspaceId),
        eq(runEvents.runId, runId),
        gt(runEvents.seq, afterSeq),
      ),
    )
    .orderBy(asc(runEvents.seq));
}

/**
 * Añade un evento con el siguiente `seq` libre. El UNIQUE(run_id, seq) garantiza
 * orden total; ante una colisión concurrente se reintenta.
 */
export async function appendRunEvent(
  db: DbOrTx,
  input: { workspaceId: string; runId: string; type: RunEventType; data: Record<string, unknown> },
): Promise<RunEventRow> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const rows = await db.execute<RunEventRow>(sql`
        insert into run_events (workspace_id, run_id, seq, type, data)
        select ${input.workspaceId}, ${input.runId},
               coalesce(max(seq), 0) + 1, ${input.type}, ${JSON.stringify(input.data)}::jsonb
        from run_events where run_id = ${input.runId}
        returning id, workspace_id as "workspaceId", run_id as "runId", seq, type, data,
                  created_at as "createdAt"`);
      const row = rows[0];
      if (row) return row;
    } catch (err) {
      if (!isUniqueViolation(err) || attempt === 4) throw err;
    }
  }
  throw new Error('appendRunEvent: no se pudo asignar seq');
}

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === '23505' || e?.cause?.code === '23505';
}

// ───────────── cancelación ─────────────

/**
 * Cancela un run en cola directamente; si ya está corriendo, marca la solicitud
 * para que el worker aborte cooperativamente.
 */
export async function requestCancel(db: DbOrTx, workspaceId: string, runId: string) {
  const now = new Date();
  const cancelledQueued = await db
    .update(runs)
    .set({ status: 'cancelled', cancelRequestedAt: now, finishedAt: now })
    .where(and(eq(runs.workspaceId, workspaceId), eq(runs.id, runId), eq(runs.status, 'queued')))
    .returning();
  if (cancelledQueued[0]) return { outcome: 'cancelled' as const, run: cancelledQueued[0] };

  const flagged = await db
    .update(runs)
    .set({ cancelRequestedAt: now })
    .where(
      and(
        eq(runs.workspaceId, workspaceId),
        eq(runs.id, runId),
        eq(runs.status, 'running'),
        isNull(runs.cancelRequestedAt),
      ),
    )
    .returning();
  if (flagged[0]) return { outcome: 'requested' as const, run: flagged[0] };
  return { outcome: 'noop' as const, run: null };
}

// ───────────── worker (contexto de sistema: el job solo transporta runId) ─────────────

/** Claim atómico: solo un worker puede pasar un run de queued → running. */
export async function claimRun(db: DbOrTx, runId: string, workerId: string) {
  const now = new Date();
  const rows = await db
    .update(runs)
    .set({ status: 'running', startedAt: now, heartbeatAt: now, workerId })
    .where(and(eq(runs.id, runId), eq(runs.status, 'queued'), isNull(runs.cancelRequestedAt)))
    .returning();
  return rows[0] ?? null;
}

export async function heartbeatRun(db: DbOrTx, runId: string, workerId: string) {
  const rows = await db
    .update(runs)
    .set({ heartbeatAt: new Date() })
    .where(and(eq(runs.id, runId), eq(runs.workerId, workerId), eq(runs.status, 'running')))
    .returning({ cancelRequestedAt: runs.cancelRequestedAt });
  return rows[0] ?? null;
}

export async function isCancelRequested(db: DbOrTx, runId: string) {
  const rows = await db
    .select({ at: runs.cancelRequestedAt })
    .from(runs)
    .where(eq(runs.id, runId))
    .limit(1);
  return Boolean(rows[0]?.at);
}

export async function finishRun(
  db: DbOrTx,
  input: {
    runId: string;
    workerId: string;
    status: Extract<RunStatus, 'succeeded' | 'failed' | 'cancelled' | 'timed_out'>;
    errorCode?: RunErrorCode | null;
    errorMessage?: string | null;
  },
) {
  const rows = await db
    .update(runs)
    .set({
      status: input.status,
      errorCode: input.errorCode ?? null,
      errorMessage: input.errorMessage ?? null,
      finishedAt: new Date(),
    })
    .where(
      and(eq(runs.id, input.runId), eq(runs.workerId, input.workerId), eq(runs.status, 'running')),
    )
    .returning();
  return rows[0] ?? null;
}

/** Falla un run en cola que no puede ejecutarse (p. ej. proveedor eliminado). */
export async function failQueuedRun(
  db: DbOrTx,
  runId: string,
  errorCode: RunErrorCode,
  errorMessage: string,
) {
  const rows = await db
    .update(runs)
    .set({ status: 'failed', errorCode, errorMessage, finishedAt: new Date() })
    .where(and(eq(runs.id, runId), eq(runs.status, 'queued')))
    .returning();
  return rows[0] ?? null;
}

export async function getRunById(db: DbOrTx, runId: string) {
  const rows = await db.select().from(runs).where(eq(runs.id, runId)).limit(1);
  return rows[0] ?? null;
}

/** Runs `running` cuyo worker dejó de latir: se marcan como fallidos (worker_lost). */
export async function reapStaleRuns(db: DbOrTx, staleBefore: Date) {
  return db
    .update(runs)
    .set({
      status: 'failed',
      errorCode: 'worker_lost',
      errorMessage: 'El worker dejó de responder durante la ejecución.',
      finishedAt: new Date(),
    })
    .where(and(eq(runs.status, 'running'), lt(runs.heartbeatAt, staleBefore)))
    .returning({ id: runs.id, workspaceId: runs.workspaceId });
}

export async function listQueuedRunIds(db: DbOrTx, createdBefore: Date, limit = 500) {
  const rows = await db
    .select({ id: runs.id })
    .from(runs)
    .where(and(eq(runs.status, 'queued'), lt(runs.createdAt, createdBefore)))
    .orderBy(asc(runs.createdAt))
    .limit(limit);
  return rows.map((r) => r.id);
}

// ───────────── uso ─────────────

export async function insertUsage(
  db: DbOrTx,
  input: {
    workspaceId: string;
    runId: string;
    agentId: string;
    providerId: string | null;
    model: string | null;
    inputTokens: number;
    outputTokens: number;
    tokenSource: 'provider' | 'estimated';
    latencyMs: number;
    timeToFirstTokenMs: number | null;
    costUsd: number | null;
    pricingSnapshot: ModelPricing | null;
  },
) {
  await db.insert(usageEvents).values(input).onConflictDoNothing({ target: usageEvents.runId });
}

export async function countRunsSince(db: DbOrTx, workspaceId: string, since: Date) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(runs)
    .where(and(eq(runs.workspaceId, workspaceId), gte(runs.createdAt, since)));
  return row?.n ?? 0;
}

export async function sumTokensSince(db: DbOrTx, workspaceId: string, since: Date) {
  const [row] = await db
    .select({
      n: sql<number>`coalesce(sum(${usageEvents.inputTokens} + ${usageEvents.outputTokens}), 0)::int`,
    })
    .from(usageEvents)
    .where(and(eq(usageEvents.workspaceId, workspaceId), gte(usageEvents.createdAt, since)));
  return row?.n ?? 0;
}

export async function activeRunIdsForWorkspace(db: DbOrTx, workspaceId: string) {
  return db
    .select({ id: runs.id })
    .from(runs)
    .where(and(eq(runs.workspaceId, workspaceId), inArray(runs.status, ['queued', 'running'])));
}

export async function getRunUsage(db: DbOrTx, workspaceId: string, runId: string) {
  const rows = await db
    .select({ usage: usageEvents, agentName: agents.name })
    .from(runs)
    .innerJoin(agents, and(eq(agents.workspaceId, runs.workspaceId), eq(agents.id, runs.agentId)))
    .leftJoin(usageEvents, eq(usageEvents.runId, runs.id))
    .where(and(eq(runs.workspaceId, workspaceId), eq(runs.id, runId)))
    .limit(1);
  return rows[0] ?? null;
}
