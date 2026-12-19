import { randomBytes, randomUUID } from 'node:crypto';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import pino from 'pino';
import { sql } from 'drizzle-orm';
import { busNames, loadEnv } from '@lisa/config';
import type { LisaEnv } from '@lisa/config';
import { createDb, identityRepo, providersRepo } from '@lisa/db';
import type { Role } from '@lisa/domain';
import { MOCK_MODELS } from '@lisa/providers';
import { secretBoxFromEnv } from '@lisa/security';
import { processRun } from '../../../worker/src/process-run';
import type { WorkerDeps } from '../../../worker/src/process-run';
import { buildApp } from '../../src/app';
import { hashPassword } from '../../src/lib/passwords';
import { RunEventHub } from '../../src/lib/run-hub';
import { TEST_DATABASE_URL, TEST_ORIGIN, TEST_REDIS_URL } from './test-env';

export const PASSWORD = 'contraseña-de-prueba-larga';

export function testEnv(overrides: Record<string, string> = {}): LisaEnv {
  return loadEnv({
    NODE_ENV: 'test',
    LISA_LOG_LEVEL: 'fatal',
    LISA_DATABASE_URL: TEST_DATABASE_URL,
    LISA_REDIS_URL: TEST_REDIS_URL,
    LISA_REDIS_PREFIX: `lisa-test-${randomBytes(3).toString('hex')}`,
    LISA_MASTER_KEY: randomBytes(32).toString('base64'),
    LISA_ALLOWED_ORIGINS: TEST_ORIGIN,
    LISA_ENABLE_MOCK_PROVIDER: 'true',
    LISA_RUN_TIMEOUT_MS: '20000',
    ...overrides,
  });
}

export async function createHarness(overrides: Record<string, string> = {}) {
  const env = testEnv(overrides);
  const { db, close } = createDb(env.LISA_DATABASE_URL, { max: 8, appName: 'lisa-test' });
  const redis = new Redis(env.LISA_REDIS_URL, { maxRetriesPerRequest: 3 });
  const sub = new Redis(env.LISA_REDIS_URL, { maxRetriesPerRequest: null });
  const names = busNames(env.LISA_REDIS_PREFIX);
  const queueConn = new Redis(env.LISA_REDIS_URL, { maxRetriesPerRequest: null });
  const runsQueue = new Queue(names.runsQueue, {
    connection: queueConn,
    prefix: names.queuePrefix,
  });
  const secretBox = secretBoxFromEnv(env);
  const app = await buildApp(
    { env, db, redis, hub: new RunEventHub(sub), runsQueue, secretBox, version: 'test' },
    { logger: false },
  );
  await app.ready();

  const workerDeps: WorkerDeps = {
    env,
    db,
    redis,
    secretBox,
    workerId: `test-worker-${randomBytes(2).toString('hex')}`,
    log: pino({ level: 'silent' }),
    active: new Map(),
    heartbeatMs: 200,
  };

  return {
    env,
    app,
    db,
    redis,
    runsQueue,
    secretBox,
    names,
    workerDeps,
    runWorker: (runId: string, deps: Partial<WorkerDeps> = {}) =>
      processRun({ ...workerDeps, ...deps }, runId),
    async close() {
      await app.close();
      await runsQueue.obliterate({ force: true }).catch(() => {});
      await runsQueue.close();
      const keys = await redis.keys(`${env.LISA_REDIS_PREFIX}*`);
      if (keys.length) await redis.del(...keys);
      redis.disconnect();
      sub.disconnect();
      queueConn.disconnect();
      await close();
    },
  };
}

export type Harness = Awaited<ReturnType<typeof createHarness>>;

export async function resetDb(h: Harness) {
  await h.db.execute(sql`truncate table users, workspaces, audit_events restart identity cascade`);
}

export interface Seeded {
  wsA: { id: string };
  wsB: { id: string };
  users: Record<'adminA' | 'editorA' | 'viewerA' | 'adminB', { id: string; email: string }>;
  mockA: string;
  mockB: string;
}

/** Dos workspaces aislados con usuarios de cada rol y un proveedor mock en cada uno. */
export async function seed(h: Harness): Promise<Seeded> {
  await resetDb(h);
  const passwordHash = await hashPassword(PASSWORD);
  const wsA = await identityRepo.createWorkspace(h.db, { slug: 'ws-a', name: 'Workspace A' });
  const wsB = await identityRepo.createWorkspace(h.db, { slug: 'ws-b', name: 'Workspace B' });
  const mk = async (key: string, ws: string, role: Role) => {
    const u = await identityRepo.createUser(h.db, {
      email: `${key}@lisa.test`,
      displayName: key,
      passwordHash,
    });
    await identityRepo.upsertMembership(h.db, ws, u.id, role);
    return { id: u.id, email: u.email };
  };
  const users = {
    adminA: await mk('admin-a', wsA.id, 'admin'),
    editorA: await mk('editor-a', wsA.id, 'editor'),
    viewerA: await mk('viewer-a', wsA.id, 'viewer'),
    adminB: await mk('admin-b', wsB.id, 'admin'),
  };
  const mkMock = async (ws: string) => {
    const p = await providersRepo.createProvider(h.db, {
      workspaceId: ws,
      kind: 'mock',
      name: 'Mock',
      baseUrl: null,
      userId: null,
    });
    await providersRepo.upsertModel(h.db, {
      workspaceId: ws,
      providerId: p.id,
      modelId: MOCK_MODELS[0]!.id,
      displayName: 'Mock',
      capabilities: {
        text: true,
        vision: false,
        audio: false,
        structuredOutput: false,
        toolCalling: false,
        streaming: true,
        embeddings: false,
      },
      contextWindow: 32000,
      maxOutputTokens: 4096,
      pricing: {
        inputPerMTokUsd: 1,
        outputPerMTokUsd: 2,
        effectiveDate: '2026-12-01',
        source: 'tarifa de prueba',
      },
      source: 'declared',
    });
    return p.id;
  };
  return { wsA, wsB, users, mockA: await mkMock(wsA.id), mockB: await mkMock(wsB.id) };
}

export class Client {
  constructor(
    private readonly h: Harness,
    public cookie: string | null = null,
  ) {}

  static async login(h: Harness, email: string, password = PASSWORD) {
    const res = await h.app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { 'content-type': 'application/json', origin: TEST_ORIGIN },
      payload: { email, password },
    });
    if (res.statusCode !== 200) throw new Error(`login ${email} → ${res.statusCode} ${res.body}`);
    const setCookie = String(res.headers['set-cookie']);
    return new Client(h, setCookie.split(';')[0]!);
  }

  async req(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    url: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    const mutating = method !== 'GET';
    const res = await this.h.app.inject({
      method,
      url,
      headers: {
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...(mutating ? { 'content-type': 'application/json', origin: TEST_ORIGIN } : {}),
        ...headers,
      },
      ...(mutating ? { payload: JSON.stringify(body ?? {}) } : {}),
    });
    let json: any;
    try {
      json = res.body ? JSON.parse(res.body) : null;
    } catch {
      json = null;
    }
    return { status: res.statusCode, body: json, raw: res };
  }
}

/** Crea y publica un agente listo para conversar con el mock del workspace. */
export async function publishedAgent(
  c: Client,
  providerId: string,
  slug = `agente-${randomUUID().slice(0, 8)}`,
) {
  const created = await c.req('POST', '/v1/agents', { slug, name: 'Agente de prueba' });
  if (created.status !== 201)
    throw new Error(`create agent ${created.status} ${JSON.stringify(created.body)}`);
  const config = created.body.draftConfig;
  config.profile.purpose = 'Responder preguntas de prueba.';
  config.model.providerId = providerId;
  config.model.model = MOCK_MODELS[0]!.id;
  const patched = await c.req('PATCH', `/v1/agents/${created.body.id}`, {
    revision: created.body.draftRevision,
    config,
  });
  if (patched.status !== 200)
    throw new Error(`patch ${patched.status} ${JSON.stringify(patched.body)}`);
  const pub = await c.req('POST', `/v1/agents/${created.body.id}/publish`, {
    revision: patched.body.draftRevision,
  });
  if (pub.status !== 200) throw new Error(`publish ${pub.status} ${JSON.stringify(pub.body)}`);
  return pub.body.agent as { id: string; draftRevision: number };
}
