import { randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runsRepo, schema } from '@lisa/db';
import { reapStaleRuns } from '../../../worker/src/maintenance';
import type { Harness, Seeded } from './harness';
import { Client, createHarness, publishedAgent, seed } from './harness';

let h: Harness;
let s: Seeded;
let admin: Client;
let editor: Client;

beforeAll(async () => {
  h = await createHarness();
  s = await seed(h);
  admin = await Client.login(h, s.users.adminA.email);
  editor = await Client.login(h, s.users.editorA.email);
});
afterAll(async () => h?.close());

describe('Agent Studio: borrador, publicación, versiones', () => {
  it('ciclo completo con concurrencia optimista, publicación atómica y rollback', async () => {
    const created = await editor.req('POST', '/v1/agents', {
      slug: 'ciclo',
      name: 'Ciclo',
      templateKey: 'abi',
    });
    expect(created.status).toBe(201);
    expect(created.body.published).toBeNull();
    expect(created.body.publishBlockers.length).toBeGreaterThan(0);
    expect((await editor.req('POST', '/v1/agents', { slug: 'ciclo', name: 'Dup' })).status).toBe(
      409,
    );

    // Publicar con bloqueadores → 400 con detalle.
    const blocked = await editor.req('POST', `/v1/agents/${created.body.id}/publish`, {
      revision: created.body.draftRevision,
    });
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.details.blockers.length).toBeGreaterThan(0);

    const config = created.body.draftConfig;
    config.profile.purpose = 'Probar el ciclo de vida.';
    config.model.providerId = s.mockA;
    config.model.model = 'lisa-mock-1';
    const p1 = await editor.req('PATCH', `/v1/agents/${created.body.id}`, {
      revision: created.body.draftRevision,
      config,
    });
    expect(p1.status).toBe(200);
    expect(p1.body.draftRevision).toBe(created.body.draftRevision + 1);

    // Revisión obsoleta → 409 revision_conflict (no se pierde la edición ajena).
    const stale = await editor.req('PATCH', `/v1/agents/${created.body.id}`, {
      revision: created.body.draftRevision,
      config,
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('revision_conflict');

    // Modelo inexistente en el catálogo → no publica.
    const badModel = { ...config, model: { ...config.model, model: 'no-existe' } };
    const p2 = await editor.req('PATCH', `/v1/agents/${created.body.id}`, {
      revision: p1.body.draftRevision,
      config: badModel,
    });
    const noModel = await editor.req('POST', `/v1/agents/${created.body.id}/publish`, {
      revision: p2.body.draftRevision,
    });
    expect(noModel.status).toBe(400);

    const p3 = await editor.req('PATCH', `/v1/agents/${created.body.id}`, {
      revision: p2.body.draftRevision,
      config,
    });
    const v1 = await editor.req('POST', `/v1/agents/${created.body.id}/publish`, {
      revision: p3.body.draftRevision,
      note: 'primera',
    });
    expect(v1.status).toBe(200);
    expect(v1.body.created).toBe(true);
    expect(v1.body.version.version).toBe(1);
    expect(v1.body.agent.hasUnpublishedChanges).toBe(false);

    // Publicar sin cambios no crea versión nueva.
    const same = await editor.req('POST', `/v1/agents/${created.body.id}/publish`, {
      revision: p3.body.draftRevision,
    });
    expect(same.body.created).toBe(false);

    const changed = { ...config, instructions: { system: 'Sé breve.' } };
    const p4 = await editor.req('PATCH', `/v1/agents/${created.body.id}`, {
      revision: p3.body.draftRevision,
      config: changed,
    });
    expect(p4.body.hasUnpublishedChanges).toBe(true);
    const v2 = await editor.req('POST', `/v1/agents/${created.body.id}/publish`, {
      revision: p4.body.draftRevision,
    });
    expect(v2.body.version.version).toBe(2);

    const versions = await editor.req('GET', `/v1/agents/${created.body.id}/versions`);
    expect(versions.body.items.map((v: { version: number }) => v.version)).toEqual([2, 1]);
    expect(versions.body.items[0].isActive).toBe(true);

    // La versión es inmutable y su config es exactamente la publicada.
    const v1detail = await editor.req(
      'GET',
      `/v1/agents/${created.body.id}/versions/${v1.body.version.id}`,
    );
    expect(v1detail.body.config.instructions.system).toBe('');

    // Rollback a v1.
    const rb = await editor.req(
      'POST',
      `/v1/agents/${created.body.id}/versions/${v1.body.version.id}/activate`,
    );
    expect(rb.status).toBe(200);
    expect(rb.body.published.version).toBe(1);

    const prompt = await editor.req(
      'GET',
      `/v1/agents/${created.body.id}/system-prompt?source=published`,
    );
    expect(prompt.body.systemPrompt).toContain('Probar el ciclo de vida.');
    expect(prompt.body.systemPrompt).not.toContain('Sé breve.');

    // Auditoría registrada.
    const audit = await admin.req('GET', '/v1/audit');
    const actions = audit.body.items.map((a: { action: string }) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining(['agent.create', 'agent.publish', 'agent.rollback']),
    );
  });

  it('archivar impide conversar', async () => {
    const agent = await publishedAgent(editor, s.mockA);
    expect((await editor.req('POST', `/v1/agents/${agent.id}/archive`)).status).toBe(200);
    const conv = await editor.req('POST', '/v1/conversations', { agentId: agent.id });
    expect(conv.status).toBe(409);
    const list = await editor.req('GET', '/v1/agents');
    expect(list.body.items.map((a: { id: string }) => a.id)).not.toContain(agent.id);
  });

  it('un agente sin publicar no admite conversaciones', async () => {
    const created = await editor.req('POST', '/v1/agents', { slug: 'sin-publicar', name: 'X' });
    const conv = await editor.req('POST', '/v1/conversations', { agentId: created.body.id });
    expect(conv.status).toBe(409);
    expect(conv.body.error.code).toBe('agent_not_published');
  });
});

describe('credenciales de proveedores', () => {
  it('se cifran, nunca se devuelven y no aparecen en auditoría', async () => {
    const secret = `sk-test-${randomUUID()}`;
    const p = await admin.req('POST', '/v1/providers', {
      kind: 'openai_compatible',
      name: 'Remoto',
      baseUrl: 'https://api.example.com/v1',
    });
    expect(p.status).toBe(201);
    const set = await admin.req('PUT', `/v1/providers/${p.body.id}/credential`, { apiKey: secret });
    expect(set.status).toBe(200);
    expect(set.body.credential.configured).toBe(true);
    expect(JSON.stringify(set.body)).not.toContain(secret);
    const list = await admin.req('GET', '/v1/providers');
    expect(JSON.stringify(list.body)).not.toContain(secret);
    const rows = await h.db.select().from(schema.providerCredentials);
    expect(rows.some((r) => r.ciphertext.includes(secret))).toBe(false);
    const audit = await h.db.select().from(schema.auditEvents);
    expect(JSON.stringify(audit)).not.toContain(secret);
    // Reemplazar y borrar.
    expect(
      (await admin.req('DELETE', `/v1/providers/${p.body.id}/credential`)).body.credential
        .configured,
    ).toBe(false);
  });

  it('SSRF: rechaza metadatos cloud y loopback si no están autorizados', async () => {
    for (const baseUrl of [
      'http://169.254.169.254/latest',
      'http://127.0.0.1:11434/v1',
      'http://localhost:11434/v1',
      'file:///etc/passwd',
    ]) {
      const r = await admin.req('POST', '/v1/providers', {
        kind: 'openai_compatible',
        name: `ssrf-${baseUrl.length}`,
        baseUrl,
      });
      expect(r.status, baseUrl).toBe(400);
    }
  });
});

describe('conversación, ejecución y streaming', () => {
  let agentId: string;
  let convId: string;

  beforeAll(async () => {
    agentId = (await publishedAgent(editor, s.mockA)).id;
    convId = (await editor.req('POST', '/v1/conversations', { agentId })).body.id;
  });

  it('mensaje → run → respuesta persistida; repetir el envío no duplica', async () => {
    const clientMessageId = randomUUID();
    const first = await editor.req('POST', `/v1/conversations/${convId}/messages`, {
      content: 'Hola LISA',
      clientMessageId,
    });
    expect(first.status).toBe(202);
    expect(first.body.created).toBe(true);
    const again = await editor.req('POST', `/v1/conversations/${convId}/messages`, {
      content: 'Hola LISA',
      clientMessageId,
    });
    expect(again.status).toBe(200);
    expect(again.body.runId).toBe(first.body.runId);

    // El run quedó encolado en BullMQ con jobId = runId.
    const job = await h.runsQueue.getJob(first.body.runId);
    expect(job?.data.runId).toBe(first.body.runId);

    await h.runWorker(first.body.runId);
    // Un job duplicado no vuelve a ejecutar (claim atómico).
    await h.runWorker(first.body.runId);

    const run = await editor.req('GET', `/v1/runs/${first.body.runId}`);
    expect(run.body.status).toBe('succeeded');
    expect(run.body.usage.tokenSource).toBe('provider');
    expect(run.body.usage.costUsd).toBeGreaterThan(0);

    const msgs = await editor.req('GET', `/v1/conversations/${convId}/messages`);
    expect(msgs.body.items.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant']);
    expect(msgs.body.items[1].content).toMatch(/^\[MOCK\]/);
    expect(msgs.body.items[1].status).toBe('complete');
  });

  it('SSE: replay completo y reanudación con Last-Event-ID sin duplicados', async () => {
    const post = await editor.req('POST', `/v1/conversations/${convId}/messages`, {
      content: 'segundo',
      clientMessageId: randomUUID(),
    });
    await h.runWorker(post.body.runId);

    const all = await sse(post.body.runId);
    const seqs = all.map((e) => e.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);
    expect(all[0]).toMatchObject({ type: 'run.status', data: { status: 'queued' } });
    expect(all.at(-1)).toMatchObject({ type: 'run.status', data: { status: 'succeeded' } });
    const text = all
      .filter((e) => e.type === 'message.delta')
      .map((e) => e.data.text)
      .join('');
    expect(text).toMatch(/^\[MOCK\]/);
    expect(text).toContain('mensajes previos de contexto');
    expect(all.find((e) => e.type === 'usage')?.data.simulated).toBe(true);

    const resumeFrom = seqs[2]!;
    const rest = await sse(post.body.runId, resumeFrom);
    expect(rest.map((e) => e.seq)).toEqual(seqs.filter((x) => x > resumeFrom));
  });

  it('SSE en vivo: recibe eventos mientras el worker ejecuta', async () => {
    const post = await editor.req('POST', `/v1/conversations/${convId}/messages`, {
      content: 'en vivo',
      clientMessageId: randomUUID(),
    });
    const streamP = sse(post.body.runId);
    await new Promise((r) => setTimeout(r, 150));
    await h.runWorker(post.body.runId);
    const events = await streamP;
    expect(events.at(-1)?.data.status).toBe('succeeded');
  });

  it('cancelación durante el streaming guarda la respuesta parcial', async () => {
    const post = await editor.req('POST', `/v1/conversations/${convId}/messages`, {
      content: 'largo #mock:slow',
      clientMessageId: randomUUID(),
    });
    const work = h.runWorker(post.body.runId);
    await waitFor(
      async () =>
        (await editor.req('GET', `/v1/runs/${post.body.runId}`)).body.status === 'running',
    );
    await new Promise((r) => setTimeout(r, 700));
    const c = await editor.req('POST', `/v1/runs/${post.body.runId}/cancel`);
    expect(c.status).toBe(200);
    // El worker en proceso recibe la señal mediante el heartbeat (cancel_requested_at).
    await work;
    const run = await editor.req('GET', `/v1/runs/${post.body.runId}`);
    expect(run.body.status).toBe('cancelled');
    const msgs = await editor.req('GET', `/v1/conversations/${convId}/messages`);
    const last = msgs.body.items.at(-1);
    expect(last.role).toBe('assistant');
    expect(last.status).toBe('partial');
  });

  it('cancelar un run en cola lo cierra sin ejecutarlo', async () => {
    const post = await editor.req('POST', `/v1/conversations/${convId}/messages`, {
      content: 'nunca',
      clientMessageId: randomUUID(),
    });
    const c = await editor.req('POST', `/v1/runs/${post.body.runId}/cancel`);
    expect(c.body.status).toBe('cancelled');
    await h.runWorker(post.body.runId);
    expect((await editor.req('GET', `/v1/runs/${post.body.runId}`)).body.status).toBe('cancelled');
    const events = await sse(post.body.runId);
    expect(events.at(-1)?.data.status).toBe('cancelled');
  });

  it('errores del proveedor se clasifican y no generan mensaje', async () => {
    for (const [content, code] of [
      ['#mock:error', 'provider_upstream'],
      ['#mock:429', 'provider_rate_limited'],
    ] as const) {
      const post = await editor.req('POST', `/v1/conversations/${convId}/messages`, {
        content,
        clientMessageId: randomUUID(),
      });
      await h.runWorker(post.body.runId);
      const run = await editor.req('GET', `/v1/runs/${post.body.runId}`);
      expect(run.body.status).toBe('failed');
      expect(run.body.errorCode).toBe(code);
    }
  });

  it('presupuesto diario: corta al alcanzar el límite', async () => {
    await h.db
      .update(schema.workspaceLimits)
      .set({ maxRunsPerDay: 1 })
      .where(sql`workspace_id = ${s.wsA.id}`);
    try {
      const r = await editor.req('POST', `/v1/conversations/${convId}/messages`, {
        content: 'sobre el límite',
        clientMessageId: randomUUID(),
      });
      expect(r.status).toBe(429);
      expect(r.body.error.code).toBe('budget_exceeded');
    } finally {
      await h.db
        .update(schema.workspaceLimits)
        .set({ maxRunsPerDay: 500 })
        .where(sql`workspace_id = ${s.wsA.id}`);
    }
  });

  it('uso agregado calculado solo de datos reales', async () => {
    const u = await editor.req('GET', '/v1/usage?period=24h');
    expect(u.status).toBe(200);
    expect(u.body.runsByStatus.succeeded).toBeGreaterThanOrEqual(3);
    expect(u.body.totals.inputTokens).toBeGreaterThan(0);
    expect(u.body.byAgent[0].agentName).toBeTruthy();
    expect(u.body.limits.maxRunsPerDay).toBe(500);
  });

  it('reaper: run sin heartbeat → failed (worker_lost) con evento terminal', async () => {
    const post = await editor.req('POST', `/v1/conversations/${convId}/messages`, {
      content: 'huérfano',
      clientMessageId: randomUUID(),
    });
    const claimed = await runsRepo.claimRun(h.db, post.body.runId, 'worker-muerto');
    expect(claimed).not.toBeNull();
    await h.db
      .update(schema.runs)
      .set({ heartbeatAt: new Date(Date.now() - 5 * 60_000) })
      .where(sql`id = ${post.body.runId}`);
    const n = await reapStaleRuns({
      db: h.db,
      redis: h.redis,
      prefix: h.env.LISA_REDIS_PREFIX,
      log: h.workerDeps.log,
    });
    expect(n).toBe(1);
    const run = await editor.req('GET', `/v1/runs/${post.body.runId}`);
    expect(run.body.status).toBe('failed');
    expect(run.body.errorCode).toBe('worker_lost');
    const events = await sse(post.body.runId);
    expect(events.at(-1)?.data).toMatchObject({ status: 'failed', errorCode: 'worker_lost' });
  });
});

describe('adaptador real (OpenAI-compatible) de punta a punta contra servidor de contrato local', () => {
  let h2: Harness;
  let server: http.Server;
  let baseUrl: string;
  const auths: string[] = [];

  beforeAll(async () => {
    server = http.createServer(async (req, res) => {
      for await (const _ of req) void _;
      auths.push(String(req.headers.authorization));
      if (req.url === '/v1/models') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ data: [{ id: 'contrato-1' }] }));
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const t of ['Respuesta ', 'del ', 'servidor ', 'de contrato']) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`);
      }
      res.write(
        `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 40, completion_tokens: 6 } })}\n\n`,
      );
      res.end('data: [DONE]\n\n');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
    // Instancia separada que autoriza destinos privados (como se haría para Ollama en LAN).
    h2 = await createHarness({ LISA_ALLOW_PRIVATE_PROVIDER_HOSTS: 'true' });
    await seed(h2);
  });
  afterAll(async () => {
    await h2?.close();
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('prueba de conexión, importación de modelo, publicación y chat con credencial descifrada solo en servidor', async () => {
    const a = await Client.login(h2, 'admin-a@lisa.test');
    const p = await a.req('POST', '/v1/providers', {
      kind: 'openai_compatible',
      name: 'Contrato',
      baseUrl,
    });
    expect(p.status).toBe(201);
    await a.req('PUT', `/v1/providers/${p.body.id}/credential`, { apiKey: 'clave-de-contrato' });

    const test = await a.req('POST', `/v1/providers/${p.body.id}/test`);
    expect(test.body).toMatchObject({ ok: true, detectedModels: ['contrato-1'] });
    expect(auths.at(-1)).toBe('Bearer clave-de-contrato');

    expect(
      (await a.req('POST', `/v1/providers/${p.body.id}/models/import`, { modelIds: ['inventado'] }))
        .status,
    ).toBe(400);
    const imp = await a.req('POST', `/v1/providers/${p.body.id}/models/import`, {
      modelIds: ['contrato-1'],
    });
    expect(imp.body.items[0]).toMatchObject({
      modelId: 'contrato-1',
      source: 'detected',
      pricing: null,
    });

    const created = await a.req('POST', '/v1/agents', { slug: 'real', name: 'Real' });
    const config = created.body.draftConfig;
    config.profile.purpose = 'x';
    config.model.providerId = p.body.id;
    config.model.model = 'contrato-1';
    const patched = await a.req('PATCH', `/v1/agents/${created.body.id}`, {
      revision: created.body.draftRevision,
      config,
    });
    expect(
      (
        await a.req('POST', `/v1/agents/${created.body.id}/publish`, {
          revision: patched.body.draftRevision,
        })
      ).status,
    ).toBe(200);
    const conv = await a.req('POST', '/v1/conversations', { agentId: created.body.id });
    const post = await a.req('POST', `/v1/conversations/${conv.body.id}/messages`, {
      content: 'hola',
      clientMessageId: randomUUID(),
    });
    await h2.runWorker(post.body.runId);

    const run = await a.req('GET', `/v1/runs/${post.body.runId}`);
    expect(run.body.status).toBe('succeeded');
    expect(run.body.usage).toMatchObject({
      inputTokens: 40,
      outputTokens: 6,
      tokenSource: 'provider',
      costUsd: null,
    });
    const msgs = await a.req('GET', `/v1/conversations/${conv.body.id}/messages`);
    expect(msgs.body.items.at(-1).content).toBe('Respuesta del servidor de contrato');
  });
});

// ───────────── utilidades ─────────────

async function sse(runId: string, lastEventId?: number) {
  if (!h.app.server.listening) await h.app.listen({ port: 0, host: '127.0.0.1' });
  const port = (h.app.server.address() as AddressInfo).port;
  const res = await fetch(`http://127.0.0.1:${port}/v1/runs/${runId}/events`, {
    headers: {
      cookie: editor.cookie!,
      ...(lastEventId !== undefined ? { 'last-event-id': String(lastEventId) } : {}),
    },
    signal: AbortSignal.timeout(15_000),
  });
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/event-stream');
  const text = await res.text();
  return text
    .split('\n\n')
    .map((block) => block.split('\n').find((l) => l.startsWith('data: ')))
    .filter((l): l is string => Boolean(l))
    .map((l) => JSON.parse(l.slice(6)) as { seq: number; type: string; data: Record<string, any> });
}

async function waitFor(cond: () => Promise<boolean>, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await cond()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('waitFor: timeout');
}
