/**
 * Estimación de tokens cuando el proveedor no informa uso real.
 * ~4 caracteres por token es una heurística conocida para texto latino; se marca
 * SIEMPRE como estimación (`token_source = 'estimated'`) y nunca se presenta como exacta.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

/** Coste estimado en USD a partir de una tarifa declarada; null si no hay tarifa. */
export function estimateCostUsd(
  pricing: { inputPerMTokUsd: number; outputPerMTokUsd: number } | null | undefined,
  inputTokens: number,
  outputTokens: number,
): number | null {
  if (!pricing) return null;
  const cost =
    (inputTokens / 1_000_000) * pricing.inputPerMTokUsd +
    (outputTokens / 1_000_000) * pricing.outputPerMTokUsd;
  return Math.round(cost * 1_000_000) / 1_000_000;
}
