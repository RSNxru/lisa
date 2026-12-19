import { and, desc, eq, gte, lt, sql } from 'drizzle-orm';
import type { DbOrTx } from '../client';
import { agents, auditEvents, runs, usageEvents, workspaceLimits } from '../schema';

/**
 * Resumen calculado SOLO con datos persistidos. Si no hay datos, devuelve ceros y
 * listas vacías; el coste se separa en "conocido" y "runs sin tarifa".
 */
export async function usageSummary(db: DbOrTx, workspaceId: string, since: Date) {
  const statusRows = await db
    .select({ status: runs.status, n: sql<number>`count(*)::int` })
    .from(runs)
    .where(and(eq(runs.workspaceId, workspaceId), gte(runs.createdAt, since)))
    .groupBy(runs.status);

  const [totals] = await db
    .select({
      inputTokens: sql<number>`coalesce(sum(${usageEvents.inputTokens}), 0)::int`,
      outputTokens: sql<number>`coalesce(sum(${usageEvents.outputTokens}), 0)::int`,
      estimatedTokenRuns: sql<number>`count(*) filter (where ${usageEvents.tokenSource} = 'estimated')::int`,
      costUsd: sql<number | null>`sum(${usageEvents.costUsd})::float8`,
      runsWithoutPricing: sql<number>`count(*) filter (where ${usageEvents.costUsd} is null)::int`,
      measuredRuns: sql<number>`count(*)::int`,
      p50LatencyMs: sql<
        number | null
      >`percentile_cont(0.5) within group (order by ${usageEvents.latencyMs})::float8`,
      p95LatencyMs: sql<
        number | null
      >`percentile_cont(0.95) within group (order by ${usageEvents.latencyMs})::float8`,
    })
    .from(usageEvents)
    .where(and(eq(usageEvents.workspaceId, workspaceId), gte(usageEvents.createdAt, since)));

  const byAgent = await db
    .select({
      agentId: usageEvents.agentId,
      agentName: agents.name,
      runs: sql<number>`count(*)::int`,
      tokens: sql<number>`coalesce(sum(${usageEvents.inputTokens} + ${usageEvents.outputTokens}), 0)::int`,
      costUsd: sql<number | null>`sum(${usageEvents.costUsd})::float8`,
    })
    .from(usageEvents)
    .innerJoin(
      agents,
      and(eq(agents.workspaceId, usageEvents.workspaceId), eq(agents.id, usageEvents.agentId)),
    )
    .where(and(eq(usageEvents.workspaceId, workspaceId), gte(usageEvents.createdAt, since)))
    .groupBy(usageEvents.agentId, agents.name)
    .orderBy(desc(sql`count(*)`))
    .limit(20);

  const byModel = await db
    .select({
      providerId: usageEvents.providerId,
      model: usageEvents.model,
      runs: sql<number>`count(*)::int`,
      tokens: sql<number>`coalesce(sum(${usageEvents.inputTokens} + ${usageEvents.outputTokens}), 0)::int`,
      costUsd: sql<number | null>`sum(${usageEvents.costUsd})::float8`,
    })
    .from(usageEvents)
    .where(and(eq(usageEvents.workspaceId, workspaceId), gte(usageEvents.createdAt, since)))
    .groupBy(usageEvents.providerId, usageEvents.model)
    .orderBy(desc(sql`count(*)`))
    .limit(20);

  const errorRows = await db
    .select({ code: runs.errorCode, n: sql<number>`count(*)::int` })
    .from(runs)
    .where(
      and(
        eq(runs.workspaceId, workspaceId),
        gte(runs.createdAt, since),
        sql`${runs.errorCode} is not null`,
      ),
    )
    .groupBy(runs.errorCode);

  return {
    runsByStatus: Object.fromEntries(statusRows.map((r) => [r.status, r.n])) as Record<
      string,
      number
    >,
    totals: totals!,
    byAgent,
    byModel,
    errorsByCode: Object.fromEntries(errorRows.map((r) => [r.code ?? 'unknown', r.n])) as Record<
      string,
      number
    >,
  };
}

export async function getWorkspaceLimits(db: DbOrTx, workspaceId: string) {
  const rows = await db
    .select()
    .from(workspaceLimits)
    .where(eq(workspaceLimits.workspaceId, workspaceId))
    .limit(1);
  return rows[0] ?? { workspaceId, maxRunsPerDay: 500, maxTokensPerDay: 2_000_000 };
}

// ───────────── auditoría (append-only desde la aplicación) ─────────────

export async function insertAudit(
  db: DbOrTx,
  input: {
    workspaceId: string | null;
    actorUserId: string | null;
    action: string;
    targetType?: string | null;
    targetId?: string | null;
    metadata?: Record<string, unknown>;
    ip?: string | null;
    requestId?: string | null;
  },
) {
  await db.insert(auditEvents).values({
    workspaceId: input.workspaceId,
    actorUserId: input.actorUserId,
    action: input.action,
    targetType: input.targetType ?? null,
    targetId: input.targetId ?? null,
    metadata: input.metadata ?? {},
    ip: input.ip ?? null,
    requestId: input.requestId ?? null,
  });
}

export async function listAudit(
  db: DbOrTx,
  input: { workspaceId: string; beforeId?: number; limit: number },
) {
  const conds = [eq(auditEvents.workspaceId, input.workspaceId)];
  if (input.beforeId !== undefined) conds.push(lt(auditEvents.id, input.beforeId));
  return db
    .select()
    .from(auditEvents)
    .where(and(...conds))
    .orderBy(desc(auditEvents.id))
    .limit(input.limit);
}
