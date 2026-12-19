import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { busNames, loadEnv } from '@lisa/config';
import { createDb } from '@lisa/db';
import { buildApp } from './app';
import { secretBoxFromEnv } from '@lisa/security';
import { RunEventHub } from './lib/run-hub';

const VERSION = process.env.LISA_VERSION ?? '0.1.0-dev';

async function main() {
  const env = loadEnv();
  const { db, close } = createDb(env.LISA_DATABASE_URL, { appName: 'lisa-api' });
  const redis = new Redis(env.LISA_REDIS_URL, { maxRetriesPerRequest: 3 });
  const sub = new Redis(env.LISA_REDIS_URL, { maxRetriesPerRequest: null });
  const names = busNames(env.LISA_REDIS_PREFIX);
  const runsQueue = new Queue(names.runsQueue, {
    connection: new Redis(env.LISA_REDIS_URL, { maxRetriesPerRequest: null }),
    prefix: names.queuePrefix,
  });

  const app = await buildApp({
    env,
    db,
    redis,
    hub: new RunEventHub(sub),
    runsQueue,
    secretBox: secretBoxFromEnv(env),
    version: VERSION,
  });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'apagando API');
    await app.close();
    await runsQueue.close();
    redis.disconnect();
    sub.disconnect();
    await close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host: env.LISA_API_HOST, port: env.LISA_API_PORT });
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
