import { sql } from 'drizzle-orm';
import { HealthResponse } from '@lisa/contracts';
import type { App, AppDeps } from '../context';

export async function healthRoutes(app: App, deps: AppDeps) {
  /** Liveness pública y mínima: no revela dependencias. */
  app.get(
    '/v1/health',
    {
      schema: { tags: ['health'], response: { 200: HealthResponse } },
      config: { rateLimit: false },
    },
    async () => ({ status: 'ok' as const, version: deps.version }),
  );

  /** Readiness interna (no se enruta públicamente en el proxy). */
  app.get(
    '/v1/ready',
    {
      schema: { tags: ['health'], response: { 200: HealthResponse, 503: HealthResponse } },
      config: { rateLimit: false },
    },
    async (_req, reply) => {
      const checks: Record<string, 'ok' | 'fail'> = {};
      try {
        await deps.db.execute(sql`select 1`);
        checks.postgres = 'ok';
      } catch {
        checks.postgres = 'fail';
      }
      try {
        checks.redis = (await deps.redis.ping()) === 'PONG' ? 'ok' : 'fail';
      } catch {
        checks.redis = 'fail';
      }
      const healthy = Object.values(checks).every((v) => v === 'ok');
      return reply
        .code(healthy ? 200 : 503)
        .send({ status: healthy ? 'ok' : 'degraded', version: deps.version, checks });
    },
  );
}
