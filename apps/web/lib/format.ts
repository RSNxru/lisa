const DEFAULT_TZ = 'America/Santiago';

export function formatDateTime(iso: string | null | undefined, tz = DEFAULT_TZ): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('es-CL', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: tz,
  }).format(new Date(iso));
}

export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return '—';
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  return rtf.format(Math.round(diff / 86400), 'day');
}

export const formatNumber = (n: number) => new Intl.NumberFormat('es-CL').format(n);

/** Coste: null significa "sin tarifa declarada", nunca cero. */
export function formatCost(usd: number | null | undefined): string {
  if (usd === null || usd === undefined) return 'Sin tarifa';
  return new Intl.NumberFormat('es-CL', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: usd < 0.01 ? 4 : 2,
    maximumFractionDigits: usd < 0.01 ? 6 : 2,
  }).format(usd);
}

export function formatMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—';
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export const RUN_STATUS_LABEL: Record<string, string> = {
  queued: 'En cola',
  running: 'Ejecutando',
  succeeded: 'Completado',
  failed: 'Fallido',
  cancelled: 'Cancelado',
  timed_out: 'Tiempo agotado',
};

export const ERROR_LABEL: Record<string, string> = {
  provider_timeout: 'El proveedor no respondió a tiempo.',
  provider_rate_limited: 'El proveedor limitó las solicitudes (429).',
  provider_auth: 'La credencial del proveedor fue rechazada.',
  provider_bad_request: 'El proveedor rechazó la solicitud.',
  provider_upstream: 'El proveedor devolvió un error.',
  provider_network: 'No se pudo contactar al proveedor.',
  provider_not_configured: 'El proveedor o modelo no está configurado.',
  agent_not_published: 'El agente no está publicado.',
  budget_exceeded: 'Se alcanzó el límite de uso.',
  run_timeout: 'Se agotó el tiempo máximo de ejecución.',
  worker_lost: 'El worker se detuvo durante la ejecución.',
  internal: 'Error interno.',
};

/** "1 ejecución", "3 ejecuciones": evita plurales incorrectos en la UI. */
export const plural = (n: number, one: string, many: string) =>
  `${formatNumber(n)} ${n === 1 ? one : many}`;
