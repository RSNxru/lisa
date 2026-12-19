import type {
  FastifyBaseLogger,
  FastifyInstance,
  RawReplyDefaultExpression,
  RawRequestDefaultExpression,
  RawServerDefault,
} from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import type { LisaEnv } from '@lisa/config';
import type { Database } from '@lisa/db';
import type { SecretBox } from '@lisa/security';
import type { RunEventHub } from './lib/run-hub';

export interface AppDeps {
  env: LisaEnv;
  db: Database;
  /** Conexión Redis para comandos, publish y rate limit. */
  redis: Redis;
  hub: RunEventHub;
  runsQueue: Queue;
  secretBox: SecretBox;
  version: string;
}

export type App = FastifyInstance<
  RawServerDefault,
  RawRequestDefaultExpression,
  RawReplyDefaultExpression,
  FastifyBaseLogger,
  ZodTypeProvider
>;
