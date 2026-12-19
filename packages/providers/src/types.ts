/**
 * Contrato mínimo de proveedor LLM de LISA. Los adaptadores traducen a/desde el
 * protocolo concreto; el runtime nunca ve detalles de un SDK específico.
 */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  /** null → no enviar (usar el valor por defecto del proveedor). */
  temperature: number | null;
  maxOutputTokens: number;
}

export type ProviderEvent =
  | { type: 'delta'; text: string }
  | { type: 'usage'; inputTokens: number; outputTokens: number }
  | { type: 'done'; finishReason: string | null };

export interface DetectedModel {
  id: string;
  ownedBy: string | null;
}

export interface LlmProvider {
  readonly kind: 'mock' | 'openai_compatible';
  /** true si las respuestas son simuladas (debe mostrarse en UI y API). */
  readonly simulated: boolean;
  stream(request: ChatRequest, signal: AbortSignal): AsyncIterable<ProviderEvent>;
  /** Petición acotada sin coste de generación (GET /models). */
  listModels(signal: AbortSignal): Promise<DetectedModel[]>;
}

export type ProviderErrorCode =
  | 'timeout'
  | 'rate_limited'
  | 'auth'
  | 'bad_request'
  | 'upstream'
  | 'network'
  | 'unsafe_destination'
  | 'aborted';

export class ProviderError extends Error {
  constructor(
    public readonly code: ProviderErrorCode,
    message: string,
    public readonly status?: number,
    public readonly retryable = false,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export function classifyHttpStatus(status: number): {
  code: ProviderErrorCode;
  retryable: boolean;
} {
  if (status === 401 || status === 403) return { code: 'auth', retryable: false };
  if (status === 408) return { code: 'timeout', retryable: true };
  if (status === 429) return { code: 'rate_limited', retryable: true };
  if (status >= 400 && status < 500) return { code: 'bad_request', retryable: false };
  return { code: 'upstream', retryable: status === 502 || status === 503 || status === 504 };
}
