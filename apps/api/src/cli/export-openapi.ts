/**
 * Exporta el documento OpenAPI a docs/api/openapi.json sin abrir puertos ni
 * conectarse a servicios: usa dependencias inertes solo para registrar rutas.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import { loadEnv } from '@lisa/config';
import type { Database } from '@lisa/db';
import { buildApp } from '../app';
import { SecretBox } from '@lisa/security';
import type { RunEventHub } from '../lib/run-hub';

const env = loadEnv({
  LISA_DATABASE_URL: 'postgres://unused@127.0.0.1:1/unused',
  LISA_REDIS_URL: 'redis://127.0.0.1:1',
  LISA_MASTER_KEY: Buffer.alloc(32).toString('base64'),
  LISA_EXPOSE_OPENAPI: 'true',
});
const inert = {} as never;
const app = await buildApp(
  {
    env,
    db: inert as Database,
    redis: { defineCommand() {} } as unknown as Redis,
    hub: inert as RunEventHub,
    runsQueue: inert as Queue,
    secretBox: new SecretBox({ current: { id: 'k0', key: Buffer.alloc(32) } }),
    version: process.env.LISA_VERSION ?? '0.1.0',
  },
  { logger: false },
);
await app.ready();
const out = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../docs/api/openapi.json',
);
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(app.swagger(), null, 2) + '\n');
console.log(`OpenAPI exportado en ${out}`);
await app.close();
