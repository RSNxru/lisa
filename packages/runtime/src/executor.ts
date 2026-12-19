import type { RunErrorCode } from '@lisa/domain';
import type { ChatRequest, LlmProvider } from '@lisa/providers';
import { ProviderError } from '@lisa/providers';

/**
 * Ejecuta UNA llamada de modelo en streaming con cancelación cooperativa y
 * timeout total. No conoce la base de datos: emite eventos por un puerto
 * inyectado (el worker los persiste y publica; los tests los capturan).
 */

export interface ExecutorPorts {
  /** Persiste y publica un evento. Debe ser rápido; se llama ~10 veces/s como máximo. */
  emit(type: 'message.delta', data: Record<string, unknown>): Promise<void>;
  now(): number;
}

export interface ExecutionResult {
  status: 'succeeded' | 'failed' | 'cancelled' | 'timed_out';
  text: string;
  usage: { inputTokens: number; outputTokens: number } | null;
  finishReason: string | null;
  latencyMs: number;
  timeToFirstTokenMs: number | null;
  error: { code: RunErrorCode; message: string } | null;
}

export async function executeModelCall(input: {
  provider: LlmProvider;
  request: ChatRequest;
  cancelSignal: AbortSignal;
  timeoutMs: number;
  ports: ExecutorPorts;
  flushIntervalMs?: number;
}): Promise<ExecutionResult> {
  const { ports } = input;
  const started = ports.now();
  const timeoutSignal = AbortSignal.timeout(input.timeoutMs);
  const signal = AbortSignal.any([input.cancelSignal, timeoutSignal]);
  const flushEvery = input.flushIntervalMs ?? 100;

  let text = '';
  let pending = '';
  let lastFlush = started;
  let ttft: number | null = null;
  let usage: ExecutionResult['usage'] = null;
  let finishReason: string | null = null;

  const flush = async () => {
    if (!pending) return;
    const chunk = pending;
    pending = '';
    lastFlush = ports.now();
    await ports.emit('message.delta', { text: chunk });
  };

  const result = (
    status: ExecutionResult['status'],
    error: ExecutionResult['error'] = null,
  ): ExecutionResult => ({
    status,
    text,
    usage,
    finishReason,
    latencyMs: ports.now() - started,
    timeToFirstTokenMs: ttft,
    error,
  });

  try {
    for await (const ev of input.provider.stream(input.request, signal)) {
      if (signal.aborted) break;
      if (ev.type === 'delta') {
        if (ttft === null) ttft = ports.now() - started;
        text += ev.text;
        pending += ev.text;
        if (ports.now() - lastFlush >= flushEvery) await flush();
      } else if (ev.type === 'usage') {
        usage = { inputTokens: ev.inputTokens, outputTokens: ev.outputTokens };
      } else if (ev.type === 'done') {
        finishReason = ev.finishReason;
      }
    }
    await flush();
    if (input.cancelSignal.aborted) return result('cancelled');
    if (timeoutSignal.aborted) {
      return result('timed_out', {
        code: 'run_timeout',
        message: 'Tiempo máximo de ejecución agotado.',
      });
    }
    return result('succeeded');
  } catch (err) {
    await flush().catch(() => {});
    if (input.cancelSignal.aborted) return result('cancelled');
    if (timeoutSignal.aborted) {
      return result('timed_out', {
        code: 'run_timeout',
        message: 'Tiempo máximo de ejecución agotado.',
      });
    }
    return result('failed', mapError(err));
  }
}

export function mapError(err: unknown): { code: RunErrorCode; message: string } {
  if (err instanceof ProviderError) {
    const map: Record<string, RunErrorCode> = {
      timeout: 'provider_timeout',
      rate_limited: 'provider_rate_limited',
      auth: 'provider_auth',
      bad_request: 'provider_bad_request',
      upstream: 'provider_upstream',
      network: 'provider_network',
      unsafe_destination: 'provider_network',
      aborted: 'internal',
    };
    return { code: map[err.code] ?? 'internal', message: err.message.slice(0, 500) };
  }
  return { code: 'internal', message: 'Error interno durante la ejecución.' };
}
