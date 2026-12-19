import type { Dispatcher } from 'undici';
import { fetch } from 'undici';
import type { ChatRequest, DetectedModel, LlmProvider, ProviderEvent } from './types';
import { ProviderError, classifyHttpStatus } from './types';
import { UnsafeDestinationError, assertSafeBaseUrl, createGuardedDispatcher } from './url-guard';

/**
 * Adaptador para servidores que implementan la API "Chat Completions" compatible
 * con OpenAI (OpenAI, Ollama /v1, vLLM, LM Studio, etc.). Sin SDK: HTTP + SSE.
 * No asume capacidades: lo que el servidor no soporte se reportará como error.
 */

export interface OpenAICompatibleOptions {
  baseUrl: string;
  apiKey: string | null;
  allowPrivateHosts: boolean;
  /** Para tests: inyectar un dispatcher. Por defecto se usa el guardado anti-SSRF. */
  dispatcher?: Dispatcher;
}

const MAX_ERROR_BODY = 300;

export class OpenAICompatibleProvider implements LlmProvider {
  readonly kind = 'openai_compatible' as const;
  readonly simulated = false;
  private readonly base: string;
  private readonly dispatcher: Dispatcher;

  constructor(private readonly opts: OpenAICompatibleOptions) {
    const url = assertSafeBaseUrl(opts.baseUrl, { allowPrivate: opts.allowPrivateHosts });
    this.base = url.toString().replace(/\/+$/, '');
    this.dispatcher = opts.dispatcher ?? createGuardedDispatcher(opts.allowPrivateHosts);
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    };
    if (this.opts.apiKey) h.authorization = `Bearer ${this.opts.apiKey}`;
    return h;
  }

  private async request(
    path: string,
    init: { method: string; body?: string; signal: AbortSignal },
  ) {
    try {
      const res = await fetch(`${this.base}${path}`, {
        method: init.method,
        headers: this.headers(),
        body: init.body,
        signal: init.signal,
        redirect: 'manual',
        dispatcher: this.dispatcher,
      });
      if (res.status >= 300 && res.status < 400) {
        throw new ProviderError(
          'bad_request',
          `redirección no permitida (${res.status})`,
          res.status,
        );
      }
      if (!res.ok) {
        const body = (await res.text().catch(() => '')).slice(0, MAX_ERROR_BODY);
        const { code, retryable } = classifyHttpStatus(res.status);
        throw new ProviderError(
          code,
          `HTTP ${res.status}: ${sanitize(body)}`,
          res.status,
          retryable,
        );
      }
      return res;
    } catch (err) {
      throw toProviderError(err, init.signal);
    }
  }

  async listModels(signal: AbortSignal): Promise<DetectedModel[]> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await this.request('/models', { method: 'GET', signal });
        const json = (await res.json()) as { data?: Array<{ id?: unknown; owned_by?: unknown }> };
        if (!Array.isArray(json.data)) {
          throw new ProviderError('upstream', 'respuesta /models sin campo data');
        }
        return json.data
          .filter((m) => typeof m.id === 'string')
          .map((m) => ({
            id: m.id as string,
            ownedBy: typeof m.owned_by === 'string' ? m.owned_by : null,
          }));
      } catch (err) {
        lastErr = err;
        // Reintento con jitter SOLO para fallos transitorios de una operación idempotente.
        if (!(err instanceof ProviderError) || !err.retryable || attempt === 2) throw err;
        await sleep(250 * 2 ** attempt + Math.random() * 250, signal);
      }
    }
    throw lastErr;
  }

  async *stream(request: ChatRequest, signal: AbortSignal): AsyncIterable<ProviderEvent> {
    const body: Record<string, unknown> = {
      model: request.model,
      messages: request.messages,
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: request.maxOutputTokens,
    };
    if (request.temperature !== null) body.temperature = request.temperature;

    // Sin reintentos: una generación iniciada no es idempotente respecto al coste.
    const res = await this.request('/chat/completions', {
      method: 'POST',
      body: JSON.stringify(body),
      signal,
    });
    if (!res.body) throw new ProviderError('upstream', 'respuesta sin cuerpo');

    let finishReason: string | null = null;
    try {
      for await (const data of sseData(res.body as unknown as AsyncIterable<Uint8Array>)) {
        if (data === '[DONE]') break;
        let chunk: OpenAIChunk;
        try {
          chunk = JSON.parse(data) as OpenAIChunk;
        } catch {
          throw new ProviderError('upstream', 'fragmento SSE no es JSON válido');
        }
        if (chunk.error) {
          throw new ProviderError('upstream', sanitize(String(chunk.error.message ?? 'error')));
        }
        const choice = chunk.choices?.[0];
        const text = choice?.delta?.content;
        if (typeof text === 'string' && text.length > 0) yield { type: 'delta', text };
        if (choice?.finish_reason) finishReason = choice.finish_reason;
        if (chunk.usage && typeof chunk.usage.prompt_tokens === 'number') {
          yield {
            type: 'usage',
            inputTokens: chunk.usage.prompt_tokens,
            outputTokens: chunk.usage.completion_tokens ?? 0,
          };
        }
      }
    } catch (err) {
      throw toProviderError(err, signal);
    }
    yield { type: 'done', finishReason };
  }
}

interface OpenAIChunk {
  choices?: Array<{ delta?: { content?: string | null }; finish_reason?: string | null }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
  error?: { message?: unknown };
}

/** Parser SSE mínimo: emite el contenido de cada evento `data:` (multi-línea unida). */
export async function* sseData(body: AsyncIterable<Uint8Array>): AsyncIterable<string> {
  const decoder = new TextDecoder();
  let buffer = '';
  let dataLines: string[] = [];
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let idx: number;
    while ((idx = buffer.search(/\r?\n/)) !== -1) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + (buffer[idx] === '\r' ? 2 : 1));
      if (line === '') {
        if (dataLines.length) yield dataLines.join('\n');
        dataLines = [];
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).replace(/^ /, ''));
      }
      // Otras líneas (event:, id:, comentarios ":") no se usan.
    }
  }
  if (dataLines.length) yield dataLines.join('\n');
}

function toProviderError(err: unknown, signal: AbortSignal): ProviderError {
  if (err instanceof ProviderError) return err;
  if (signal.aborted) return new ProviderError('aborted', 'operación cancelada');
  if (err instanceof UnsafeDestinationError)
    return new ProviderError('unsafe_destination', err.message);
  const e = err as { name?: string; cause?: unknown; message?: string };
  if (e?.cause instanceof UnsafeDestinationError) {
    return new ProviderError('unsafe_destination', e.cause.message);
  }
  if (e?.name === 'TimeoutError' || /timeout/i.test(String(e?.message))) {
    return new ProviderError('timeout', 'tiempo de espera agotado', undefined, true);
  }
  return new ProviderError('network', 'error de red al contactar al proveedor', undefined, true);
}

/** Evita reflejar cabeceras/tokens si el upstream los incluye en el mensaje de error. */
function sanitize(s: string): string {
  return s
    .replace(/(bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/\b(sk|key|token)[-_][A-Za-z0-9_-]{8,}\b/gi, '[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim();
}

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(new ProviderError('aborted', 'operación cancelada'));
      },
      { once: true },
    );
  });
}
