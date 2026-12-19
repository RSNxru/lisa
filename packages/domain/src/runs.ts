/**
 * Máquina de estados de ejecuciones (Fase 1). `waiting_approval` llegará con el
 * Tool Registry (Fase 3) mediante migración; no se declara antes de existir.
 */

export const RUN_STATUSES = [
  'queued',
  'running',
  'succeeded',
  'failed',
  'cancelled',
  'timed_out',
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const TERMINAL_STATUSES: ReadonlySet<RunStatus> = new Set([
  'succeeded',
  'failed',
  'cancelled',
  'timed_out',
]);

const TRANSITIONS: Record<RunStatus, readonly RunStatus[]> = {
  queued: ['running', 'cancelled', 'failed'],
  running: ['succeeded', 'failed', 'cancelled', 'timed_out'],
  succeeded: [],
  failed: [],
  cancelled: [],
  timed_out: [],
};

export function isTerminal(status: RunStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}

export function canTransition(from: RunStatus, to: RunStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Clasificación de errores visible para el usuario y para métricas. */
export const RUN_ERROR_CODES = [
  'provider_timeout',
  'provider_rate_limited',
  'provider_auth',
  'provider_bad_request',
  'provider_upstream',
  'provider_network',
  'provider_not_configured',
  'agent_not_published',
  'budget_exceeded',
  'run_timeout',
  'worker_lost',
  'internal',
] as const;
export type RunErrorCode = (typeof RUN_ERROR_CODES)[number];

/** Tipos de evento SSE de una ejecución. */
export const RUN_EVENT_TYPES = [
  'run.status',
  'message.delta',
  'message.completed',
  'usage',
  'run.error',
] as const;
export type RunEventType = (typeof RUN_EVENT_TYPES)[number];
