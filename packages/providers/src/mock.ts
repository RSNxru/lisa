import type { ChatRequest, DetectedModel, LlmProvider, ProviderEvent } from './types';
import { ProviderError } from './types';

/**
 * Proveedor MOCK para desarrollo y pruebas. No usa red ni genera costes.
 * Sus respuestas son SIMULADAS y deterministas, y empiezan con la etiqueta
 * "[MOCK]" para que nunca se confundan con la salida de un modelo real.
 *
 * Disparadores de prueba en el último mensaje del usuario:
 *  - "#mock:error"  → error upstream
 *  - "#mock:429"    → rate limit
 *  - "#mock:slow"   → stream lento (para probar cancelación)
 */

export const MOCK_MODELS: DetectedModel[] = [{ id: 'lisa-mock-1', ownedBy: 'lisa' }];

export class MockProvider implements LlmProvider {
  readonly kind = 'mock' as const;
  readonly simulated = true;

  constructor(private readonly opts: { delayMs?: number } = {}) {}

  async listModels(): Promise<DetectedModel[]> {
    return MOCK_MODELS;
  }

  async *stream(request: ChatRequest, signal: AbortSignal): AsyncIterable<ProviderEvent> {
    const lastUser = [...request.messages].reverse().find((m) => m.role === 'user');
    const prompt = lastUser?.content ?? '';
    if (prompt.includes('#mock:error'))
      throw new ProviderError('upstream', 'error simulado (mock)');
    if (prompt.includes('#mock:429')) {
      throw new ProviderError('rate_limited', 'rate limit simulado (mock)', 429, true);
    }
    const slow = prompt.includes('#mock:slow');
    const delay = slow ? 250 : (this.opts.delayMs ?? 15);

    const system = request.messages.find((m) => m.role === 'system')?.content ?? '';
    const history = request.messages.filter((m) => m.role !== 'system').length - 1;
    const text =
      `[MOCK] Respuesta simulada de prueba; no proviene de un modelo real. ` +
      `Recibí ${prompt.length} caracteres` +
      (history > 0 ? ` y ${history} mensajes previos de contexto` : '') +
      `. Instrucciones de sistema: ${system.length} caracteres. ` +
      `Eco: «${prompt.slice(0, 160)}»` +
      (slow ? ' ' + 'Generando lentamente para probar la cancelación. '.repeat(8) : '');

    const words = text.split(/(\s+)/);
    for (const w of words) {
      if (signal.aborted) throw new ProviderError('aborted', 'operación cancelada');
      await wait(delay, signal);
      if (w) yield { type: 'delta', text: w };
    }
    const inputChars = request.messages.reduce((n, m) => n + m.content.length, 0);
    yield {
      type: 'usage',
      inputTokens: Math.ceil(inputChars / 4),
      outputTokens: Math.ceil(text.length / 4),
    };
    yield { type: 'done', finishReason: 'stop' };
  }
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (ms <= 0) return resolve();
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
