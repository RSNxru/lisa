import { z } from 'zod';
import { AuditEventDTO, USAGE_PERIODS, UsageSummaryDTO } from '@lisa/contracts';
import { runsRepo, usageRepo } from '@lisa/db';
import type { App, AppDeps } from '../context';
import { authorize, needs } from '../plugins/auth';

const PERIOD_MS: Record<(typeof USAGE_PERIODS)[number], number> = {
  '24h': 24 * 3600_000,
  '7d': 7 * 24 * 3600_000,
  '30d': 30 * 24 * 3600_000,
};

export async function usageRoutes(app: App, deps: AppDeps) {
  const { db } = deps;

  app.get(
    '/v1/usage',
    {
      preHandler: needs('usage:read'),
      schema: {
        tags: ['usage'],
        querystring: z.object({ period: z.enum(USAGE_PERIODS).default('24h') }),
        response: { 200: UsageSummaryDTO },
      },
    },
    async (req) => {
      const ctx = authorize(req, 'usage:read');
      const now = new Date();
      const since = new Date(now.getTime() - PERIOD_MS[req.query.period]);
      const dayStart = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
      );
      const [summary, limits, runsToday, tokensToday] = await Promise.all([
        usageRepo.usageSummary(db, ctx.workspace.id, since),
        usageRepo.getWorkspaceLimits(db, ctx.workspace.id),
        runsRepo.countRunsSince(db, ctx.workspace.id, dayStart),
        runsRepo.sumTokensSince(db, ctx.workspace.id, dayStart),
      ]);
      return {
        period: req.query.period,
        since: since.toISOString(),
        ...summary,
        limits: {
          maxRunsPerDay: limits.maxRunsPerDay,
          maxTokensPerDay: limits.maxTokensPerDay,
          runsToday,
          tokensToday,
        },
      };
    },
  );

  app.get(
    '/v1/audit',
    {
      preHandler: needs('audit:read'),
      schema: {
        tags: ['audit'],
        querystring: z.object({
          beforeId: z.coerce.number().int().min(1).optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
        }),
        response: { 200: z.object({ items: z.array(AuditEventDTO) }) },
      },
    },
    async (req) => {
      const ctx = authorize(req, 'audit:read');
      const rows = await usageRepo.listAudit(db, {
        workspaceId: ctx.workspace.id,
        ...(req.query.beforeId !== undefined ? { beforeId: req.query.beforeId } : {}),
        limit: req.query.limit,
      });
      return {
        items: rows.map((r) => ({
          id: r.id,
          action: r.action,
          actorUserId: r.actorUserId,
          targetType: r.targetType,
          targetId: r.targetId,
          metadata: r.metadata,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  );
}
