import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema } from '@lisa/db';
import type { Harness, Seeded } from './harness';
import { Client, PASSWORD, createHarness, publishedAgent, seed } from './harness';
import { TEST_ORIGIN } from './test-env';

let h: Harness;
let s: Seeded;
let adminA: Client;
let editorA: Client;
let viewerA: Client;
let adminB: Client;

beforeAll(async () => {
  h = await createHarness();
  s = await seed(h);
  [adminA, editorA, viewerA, adminB] = await Promise.all([
    Client.login(h, s.users.adminA.email),
    Client.login(h, s.users.editorA.email),
    Client.login(h, s.users.viewerA.email),
    Client.login(h, s.users.adminB.email),
  ]);
});
afterAll(async () => h?.close());

describe('autenticación', () => {
  it('login emite cookie HttpOnly SameSite=Lax y devuelve permisos del rol', async () => {
    const res = await h.app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { 'content-type': 'application/json', origin: TEST_ORIGIN },
      payload: { email: s.users.viewerA.email, password: PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    const body = res.json();
    expect(body.workspace.role).toBe('viewer');
    expect(body.permissions).not.toContain('agents:write');
    expect(JSON.stringify(body)).not.toMatch(/password|hash/i);
  });

  it('credenciales inválidas: mismo error para usuario inexistente y clave incorrecta', async () => {
    const wrong = await new Client(h).req('POST', '/v1/auth/login', {
      email: s.users.adminA.email,
      password: 'incorrecta-123456',
    });
    const ghost = await new Client(h).req('POST', '/v1/auth/login', {
      email: 'nadie@lisa.test',
      password: 'incorrecta-123456',
    });
    expect(wrong.status).toBe(401);
    expect(ghost.status).toBe(401);
    expect(wrong.body.error.message).toBe(ghost.body.error.message);
  });

  it('sin sesión → 401; cookie falsa → 401', async () => {
    expect((await new Client(h).req('GET', '/v1/auth/me')).status).toBe(401);
    expect((await new Client(h, 'lisa_session=falsa').req('GET', '/v1/agents')).status).toBe(401);
  });

  it('logout revoca la sesión en el servidor', async () => {
    const c = await Client.login(h, s.users.editorA.email);
    expect((await c.req('GET', '/v1/auth/me')).status).toBe(200);
    expect((await c.req('POST', '/v1/auth/logout')).status).toBe(204);
    expect((await c.req('GET', '/v1/auth/me')).status).toBe(401);
  });

  it('el token de sesión no se guarda en claro', async () => {
    const token = adminA.cookie!.split('=')[1]!;
    const rows = await h.db.execute<{ n: number }>(
      sql`select count(*)::int as n from sessions where token_hash = ${token}`,
    );
    expect(rows[0]!.n).toBe(0);
  });

  it('cambiar a un workspace ajeno → 403', async () => {
    const r = await adminA.req('POST', '/v1/auth/workspace', { workspaceId: s.wsB.id });
    expect(r.status).toBe(403);
  });
});

describe('CSRF', () => {
  it('rechaza mutaciones con Origin no permitido', async () => {
    const r = await adminA.req(
      'POST',
      '/v1/agents',
      { slug: 'csrf', name: 'x' },
      { origin: 'https://evil.example' },
    );
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('csrf_rejected');
  });
  it('rechaza mutaciones sin Origin ni Referer', async () => {
    const res = await h.app.inject({
      method: 'POST',
      url: '/v1/agents',
      headers: { cookie: adminA.cookie!, 'content-type': 'application/json' },
      payload: JSON.stringify({ slug: 'csrf', name: 'x' }),
    });
    expect(res.statusCode).toBe(403);
  });
  it('rechaza mutaciones que no son JSON', async () => {
    const res = await h.app.inject({
      method: 'POST',
      url: '/v1/agents',
      headers: { cookie: adminA.cookie!, origin: TEST_ORIGIN, 'content-type': 'text/plain' },
      payload: 'slug=csrf',
    });
    expect([403, 415]).toContain(res.statusCode);
  });
  it('login con Origin ajeno → 403', async () => {
    const res = await h.app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
      payload: { email: s.users.adminA.email, password: PASSWORD },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe('RBAC', () => {
  it('viewer lee pero no escribe', async () => {
    expect((await viewerA.req('GET', '/v1/agents')).status).toBe(200);
    expect((await viewerA.req('POST', '/v1/agents', { slug: 'v', name: 'v' })).status).toBe(403);
    expect((await viewerA.req('POST', '/v1/providers', { kind: 'mock', name: 'x' })).status).toBe(
      403,
    );
  });
  it('editor gestiona agentes pero no proveedores ni auditoría', async () => {
    expect((await editorA.req('POST', '/v1/agents', { slug: 'editor-ok', name: 'E' })).status).toBe(
      201,
    );
    expect((await editorA.req('POST', '/v1/providers', { kind: 'mock', name: 'y' })).status).toBe(
      403,
    );
    expect(
      (await editorA.req('PUT', `/v1/providers/${s.mockA}/credential`, { apiKey: 'k' })).status,
    ).toBe(403);
    expect((await editorA.req('GET', '/v1/audit')).status).toBe(403);
  });
  it('viewer no puede conversar (crear ejecuciones con coste)', async () => {
    const agent = await publishedAgent(adminA, s.mockA);
    expect((await viewerA.req('POST', '/v1/conversations', { agentId: agent.id })).status).toBe(
      403,
    );
  });
});

describe('aislamiento entre workspaces (IDOR)', () => {
  let agentB: { id: string };
  let convB: string;
  let runB: string;

  beforeAll(async () => {
    agentB = await publishedAgent(adminB, s.mockB, 'agente-b');
    const conv = await adminB.req('POST', '/v1/conversations', { agentId: agentB.id });
    convB = conv.body.id;
    const msg = await adminB.req('POST', `/v1/conversations/${convB}/messages`, {
      content: 'secreto de B',
      clientMessageId: randomUUID(),
    });
    runB = msg.body.runId;
    await h.runWorker(runB);
  });

  it('agentes de B son invisibles para A (404, no 403)', async () => {
    expect((await adminA.req('GET', `/v1/agents/${agentB.id}`)).status).toBe(404);
    expect((await adminA.req('GET', `/v1/agents/${agentB.id}/versions`)).status).toBe(404);
    expect((await adminA.req('GET', `/v1/agents/${agentB.id}/system-prompt`)).status).toBe(404);
    const list = await adminA.req('GET', '/v1/agents');
    expect(list.body.items.map((a: { id: string }) => a.id)).not.toContain(agentB.id);
  });

  it('A no puede modificar, publicar ni archivar agentes de B', async () => {
    const detail = await adminB.req('GET', `/v1/agents/${agentB.id}`);
    expect(
      (
        await adminA.req('PATCH', `/v1/agents/${agentB.id}`, {
          revision: detail.body.draftRevision,
          config: detail.body.draftConfig,
        })
      ).status,
    ).toBe(404);
    expect(
      (await adminA.req('POST', `/v1/agents/${agentB.id}/publish`, { revision: 1 })).status,
    ).toBe(404);
    expect((await adminA.req('POST', `/v1/agents/${agentB.id}/archive`)).status).toBe(404);
  });

  it('A no puede usar el agente ni las conversaciones de B', async () => {
    expect((await adminA.req('POST', '/v1/conversations', { agentId: agentB.id })).status).toBe(
      404,
    );
    expect((await adminA.req('GET', `/v1/conversations/${convB}`)).status).toBe(404);
    expect((await adminA.req('GET', `/v1/conversations/${convB}/messages`)).status).toBe(404);
    expect(
      (
        await adminA.req('POST', `/v1/conversations/${convB}/messages`, {
          content: 'x',
          clientMessageId: randomUUID(),
        })
      ).status,
    ).toBe(404);
  });

  it('runs y stream SSE de B → 404 para A', async () => {
    expect((await adminA.req('GET', `/v1/runs/${runB}`)).status).toBe(404);
    expect((await adminA.req('GET', `/v1/runs/${runB}/events`)).status).toBe(404);
    expect((await adminA.req('POST', `/v1/runs/${runB}/cancel`)).status).toBe(404);
    const list = await adminA.req('GET', '/v1/runs');
    expect(list.body.items.map((r: { id: string }) => r.id)).not.toContain(runB);
  });

  it('proveedores de B: ni lectura, ni prueba, ni credencial, ni referencia desde un agente de A', async () => {
    const list = await adminA.req('GET', '/v1/providers');
    expect(list.body.items.map((p: { id: string }) => p.id)).not.toContain(s.mockB);
    expect((await adminA.req('POST', `/v1/providers/${s.mockB}/test`)).status).toBe(404);
    expect(
      (await adminA.req('PUT', `/v1/providers/${s.mockB}/credential`, { apiKey: 'x' })).status,
    ).toBe(404);
    const created = await adminA.req('POST', '/v1/agents', { slug: 'ref-ajena', name: 'x' });
    const config = {
      ...created.body.draftConfig,
      model: { ...created.body.draftConfig.model, providerId: s.mockB, model: 'lisa-mock-1' },
    };
    const r = await adminA.req('PATCH', `/v1/agents/${created.body.id}`, {
      revision: created.body.draftRevision,
      config,
    });
    expect(r.status).toBe(400);
  });

  it('dentro del mismo workspace, las conversaciones son privadas de su creador', async () => {
    const agent = await publishedAgent(adminA, s.mockA);
    const conv = await adminA.req('POST', '/v1/conversations', { agentId: agent.id });
    expect((await editorA.req('GET', `/v1/conversations/${conv.body.id}/messages`)).status).toBe(
      404,
    );
  });

  it('la base de datos rechaza relaciones cruzadas (FK compuesta)', async () => {
    await expect(
      h.db.insert(schema.conversations).values({
        workspaceId: s.wsA.id,
        agentId: agentB.id,
        createdBy: s.users.adminA.id,
        title: 'cruzada',
      }),
    ).rejects.toThrow();
  });
});
