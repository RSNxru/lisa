import type { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { busNames } from '@lisa/config';
import type { Database } from '@lisa/db';
import { identityRepo, runsRepo } from '@lisa/db';

export const STALE_AFTER_MS = 60_000;

/** Marca como fallidos los runs `running` cuyo worker dejó de latir. */
export async function reapStaleRuns(
  deps: { db: Database; redis: Redis; prefix: string; log: Logger },
  now = new Date(),
) {
  const names = busNames(deps.prefix);
  const reaped = await runsRepo.reapStaleRuns(deps.db, new Date(now.getTime() - STALE_AFTER_MS));
  for (const r of reaped) {
    const ev = await runsRepo.appendRunEvent(deps.db, {
      workspaceId: r.workspaceId,
      runId: r.id,
      type: 'run.status',
      data: {
        status: 'failed',
        errorCode: 'worker_lost',
        errorMessage: 'El worker dejó de responder durante la ejecución.',
      },
    });
    await deps.redis.publish(
      names.runChannel(r.id),
      JSON.stringify({
        seq: ev.seq,
        type: ev.type,
        data: ev.data,
        createdAt: new Date(ev.createdAt).toISOString(),
      }),
    );
  }
  if (reaped.length)
    deps.log.warn({ count: reaped.length }, 'runs huérfanos marcados como worker_lost');
  return reaped.length;
}

/**
 * Postgres es la fuente de verdad: si Redis perdió jobs, los runs `queued` se
 * vuelven a encolar (jobId = runId, sin duplicados).
 */
export async function requeueOrphans(
  deps: { db: Database; queue: Queue; log: Logger },
  olderThanMs = 5_000,
) {
  const ids = await runsRepo.listQueuedRunIds(deps.db, new Date(Date.now() - olderThanMs));
  let requeued = 0;
  for (const id of ids) {
    const job = await deps.queue.getJob(id);
    if (job) {
      const state = await job.getState();
      if (
        state === 'waiting' ||
        state === 'active' ||
        state === 'delayed' ||
        state === 'prioritized'
      )
        continue;
      await job.remove().catch(() => {});
    }
    await deps.queue.add(
      'execute',
      { runId: id },
      { jobId: id, removeOnComplete: 1000, removeOnFail: 5000 },
    );
    requeued++;
  }
  if (requeued) deps.log.warn({ requeued }, 'runs en cola re-encolados');
  return requeued;
}

export async function purgeExpiredSessions(db: Database) {
  await identityRepo.deleteExpiredSessions(db, new Date());
}
