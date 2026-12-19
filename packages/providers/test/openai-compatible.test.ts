import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ProviderEvent } from '../src';
import { MockProvider, OpenAICompatibleProvider, ProviderError, sseData } from '../src';

/**
 * Servidor local que implementa el protocolo Chat Completions (SSE) compatible con
 * OpenAI. Es una prueba de CONTRATO del adaptador; no sustituye la verificación
 * contra un proveedor real.
 */
let server: http.Server;
let baseUrl: string;
const seen: Array<{ path: string; auth?: string; body?: Record<string, unknown> }> = [];

beforeAll(async () => {
  server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : undefined;
    seen.push({ path: req.url ?? '', auth: req.headers.authorization, body });
    const lastContent = String(
      ((body?.messages as Array<{ content: string }> | undefined) ?? []).at(-1)?.content ?? '',
    );

    if (req.url === '/v1/models') {
      if (req.headers.authorization !== 'Bearer test-key') {
        res.writeHead(401, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'bad key Bearer test-key-leak' } }));
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(
        JSON.stringify({ data: [{ id: 'fake-1', owned_by: 'lab' }, { id: 'fake-2' }] }),
      );
    }
    if (req.url === '/v1/chat/completions') {
      if (lastContent === 'rate') {
        res.writeHead(429, { 'content-type': 'application/json' });
        return res.end('{"error":{"message":"slow down"}}');
      }
      if (lastContent === 'redirect') {
        res.writeHead(302, { location: 'http://169.254.169.254/' });
        return res.end();
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
      const parts =
        lastContent === 'slow'
          ? Array.from({ length: 50 }, (_, i) => `t${i} `)
          : ['Hola', ', ', 'mundo'];
      for (const p of parts) {
        send({ choices: [{ delta: { content: p }, finish_reason: null }] });
        if (lastContent === 'slow') await new Promise((r) => setTimeout(r, 30));
      }
      send({ choices: [{ delta: {}, finish_reason: 'stop' }] });
      send({ choices: [], usage: { prompt_tokens: 12, completion_tokens: 3 } });
      res.write('data: [DONE]\n\n');
      return res.end();
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});

afterAll(() => new Promise<void>((r) => server.close(() => r())));

async function collect(it: AsyncIterable<ProviderEvent>) {
  const out: ProviderEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

const req = (content: string) => ({
  model: 'fake-1',
  messages: [
    { role: 'system' as const, content: 'sys' },
    { role: 'user' as const, content },
  ],
  temperature: null,
  maxOutputTokens: 64,
});

describe('OpenAICompatibleProvider', () => {
  const provider = () =>
    new OpenAICompatibleProvider({ baseUrl, apiKey: 'test-key', allowPrivateHosts: true });

  it('rechaza destinos privados si no están autorizados', () => {
    expect(
      () => new OpenAICompatibleProvider({ baseUrl, apiKey: null, allowPrivateHosts: false }),
    ).toThrow();
  });

  it('lista modelos con la credencial en Authorization', async () => {
    const models = await provider().listModels(AbortSignal.timeout(5000));
    expect(models.map((m) => m.id)).toEqual(['fake-1', 'fake-2']);
    expect(seen.at(-1)?.auth).toBe('Bearer test-key');
  });

  it('error 401 se clasifica como auth y redacta tokens del cuerpo', async () => {
    const p = new OpenAICompatibleProvider({ baseUrl, apiKey: 'wrong', allowPrivateHosts: true });
    const err = await p.listModels(AbortSignal.timeout(5000)).catch((e) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect(err.code).toBe('auth');
    expect(err.message).not.toContain('test-key-leak');
  });

  it('streaming: deltas, uso informado y fin', async () => {
    const events = await collect(provider().stream(req('hola'), AbortSignal.timeout(5000)));
    const text = events
      .filter((e) => e.type === 'delta')
      .map((e) => (e as { text: string }).text)
      .join('');
    expect(text).toBe('Hola, mundo');
    expect(events).toContainEqual({ type: 'usage', inputTokens: 12, outputTokens: 3 });
    expect(events.at(-1)).toEqual({ type: 'done', finishReason: 'stop' });
    const body = seen.at(-1)?.body as Record<string, unknown>;
    expect(body.stream).toBe(true);
    expect(body.max_tokens).toBe(64);
    expect('temperature' in body).toBe(false);
  });

  it('429 → rate_limited (reintetable) sin reintentar la generación', async () => {
    const before = seen.length;
    const err = await collect(provider().stream(req('rate'), AbortSignal.timeout(5000))).catch(
      (e) => e,
    );
    expect(err.code).toBe('rate_limited');
    expect(err.retryable).toBe(true);
    expect(seen.length - before).toBe(1);
  });

  it('no sigue redirecciones', async () => {
    const err = await collect(provider().stream(req('redirect'), AbortSignal.timeout(5000))).catch(
      (e) => e,
    );
    expect(err.code).toBe('bad_request');
    expect(err.message).toMatch(/redirecci/);
  });

  it('cancelación aborta el stream', async () => {
    const ctrl = new AbortController();
    const got: ProviderEvent[] = [];
    const err = await (async () => {
      for await (const e of provider().stream(req('slow'), ctrl.signal)) {
        got.push(e);
        if (got.length === 3) ctrl.abort();
      }
    })().catch((e) => e);
    expect(err.code).toBe('aborted');
    expect(got.length).toBeLessThan(10);
  });
});

describe('sseData', () => {
  it('une líneas data multi-línea, ignora comentarios y tolera CRLF', async () => {
    const enc = new TextEncoder();
    async function* src() {
      yield enc.encode(': comentario\r\ndata: a\r\ndata: b\r\n\r\nda');
      yield enc.encode('ta: c\n\n');
    }
    const out: string[] = [];
    for await (const d of sseData(src())) out.push(d);
    expect(out).toEqual(['a\nb', 'c']);
  });
});

describe('MockProvider', () => {
  it('etiqueta su salida como simulada', async () => {
    const m = new MockProvider({ delayMs: 0 });
    expect(m.simulated).toBe(true);
    const events = await collect(m.stream(req('hola'), AbortSignal.timeout(5000)));
    const text = events
      .filter((e) => e.type === 'delta')
      .map((e) => (e as { text: string }).text)
      .join('');
    expect(text.startsWith('[MOCK]')).toBe(true);
  });
  it('disparadores de error', async () => {
    const m = new MockProvider({ delayMs: 0 });
    await expect(
      collect(m.stream(req('#mock:429'), AbortSignal.timeout(5000))),
    ).rejects.toMatchObject({
      code: 'rate_limited',
    });
  });
});
