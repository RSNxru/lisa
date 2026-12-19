import { MockProvider } from './mock';
import { OpenAICompatibleProvider } from './openai-compatible';
import type { LlmProvider } from './types';

export * from './types';
export * from './url-guard';
export { MockProvider, MOCK_MODELS } from './mock';
export { OpenAICompatibleProvider, sseData } from './openai-compatible';

export interface ProviderFactoryInput {
  kind: 'mock' | 'openai_compatible';
  baseUrl: string | null;
  apiKey: string | null;
}

export interface ProviderFactoryPolicy {
  mockEnabled: boolean;
  allowPrivateHosts: boolean;
}

export class ProviderUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProviderUnavailableError';
  }
}

export function createProvider(
  input: ProviderFactoryInput,
  policy: ProviderFactoryPolicy,
): LlmProvider {
  switch (input.kind) {
    case 'mock':
      if (!policy.mockEnabled) {
        throw new ProviderUnavailableError('El proveedor mock está deshabilitado en este entorno.');
      }
      return new MockProvider();
    case 'openai_compatible':
      if (!input.baseUrl) throw new ProviderUnavailableError('El proveedor no tiene URL base.');
      return new OpenAICompatibleProvider({
        baseUrl: input.baseUrl,
        apiKey: input.apiKey,
        allowPrivateHosts: policy.allowPrivateHosts,
      });
  }
}
