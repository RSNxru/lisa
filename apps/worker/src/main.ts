import { randomBytes } from 'node:crypto';
import os from 'node:os';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import pino from 'pino';
import { LOG_REDACT_PATHS, busNames, loadEnv } from '@lisa/config';
import { createDb } from '@lisa/db';
import { secretBoxFromEnv } from '@lisa/security';
import { purgeExpiredSessions, reapStaleRuns, requeueOrphans } from './maintenance';
import { processRun } from './process-run';

async function main() {
  const env = loadEnv();
  const log = pino({
    level: env.LISA_LOG_LEVEL,
    redact: { paths: LOG_REDACT_PATHS, censor: '[REDACTED]' },
    base: { service: 'lisa-worker' },
  });
  const workerId = `${os.hostname()}-${process.pid}-${randomBytes(3).toString('hex')}`;
  const names = busNames(env.LISA_REDIS_PREFIX);
  const { db, close } = createDb(env.LISA_DATABASE_URL, {
    max: env.LISA_WORKER_CONCURRENCY + 4,
    appName: 'lisa-worker',
  });
  const redis = new Redis(env.LISA_REDIS_URL, { maxRetriesPerRequest: 3 });
  const sub = new Redis(env.LISA_REDIS_URL, { maxRetriesPerRequest: null });
  const active = new Map<string, AbortController>();

  // Cancelación cooperativa: la API publica el runId en el canal de cancelación.
  await sub.subscribe(names.cancelChannel);
  sub.on('message', (_channel: string, runId: string) => {
    const c = active.get(runId);
    if (c) {
      log.info({ runId }, 'cancelación solicitada');
      c.abort();
    }
  });

  const deps = { env, db, redis, secretBox: secretBoxFromEnv(env), workerId, log, active };
  const queueConnection = new Redis(env.LISA_REDIS_URL, { maxRetriesPerRequest: null });
  const queue = new Queue(names.runsQueue, {
    connection: queueConnection,
    prefix: names.queuePrefix,
  });

  const worker = new Worker<{ runId: string }>(
    names.runsQueue,
    async (job) => processRun(deps, job.data.runId),
    {
      connection: new Redis(env.LISA_REDIS_URL, { maxRetriesPerRequest: null }),
      prefix: names.queuePrefix,
      concurrency: env.LISA_WORKER_CONCURRENCY,
      // Una ejecución de modelo no se reintenta automáticamente (no idempotente en coste).
      maxStalledCount: 0,
    },
  );
  worker.on('failed', (job, err) => log.error({ jobId: job?.id, err }, 'job fallido'));
  worker.on('error', (err) => log.error({ err }, 'error del worker'));

  await reapStaleRuns({ db, redis, prefix: env.LISA_REDIS_PREFIX, log });
  await requeueOrphans({ db, queue, log });

  const maintenance = setInterval(() => {
    reapStaleRuns({ db, redis, prefix: env.LISA_REDIS_PREFIX, log }).catch((err) =>
      log.error({ err }, 'reaper falló'),
    );
    requeueOrphans({ db, queue, log }, 30_000).catch((err) => log.error({ err }, 'requeue falló'));
  }, 15_000);
  const sessionsGc = setInterval(() => {
    purgeExpiredSessions(db).catch((err) => log.error({ err }, 'gc de sesiones falló'));
  }, 3600_000);

  log.info({ workerId, concurrency: env.LISA_WORKER_CONCURRENCY }, 'worker LISA iniciado');

  const shutdown = async (signal: string) => {
    log.info({ signal }, 'apagando worker');
    clearInterval(maintenance);
    clearInterval(sessionsGc);
    for (const c of active.values()) c.abort();
    await worker.close();
    await queue.close();
    sub.disconnect();
    redis.disconnect();
    await close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
