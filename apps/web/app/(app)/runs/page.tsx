'use client';

import { useState } from 'react';
import { useCan } from '@/components/shell';
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  LoadingRows,
  PageHeader,
  RunStatusTag,
  Select,
} from '@/components/ui';
import { ApiError, post } from '@/lib/api';
import {
  ERROR_LABEL,
  RUN_STATUS_LABEL,
  formatCost,
  formatDateTime,
  formatMs,
  formatNumber,
} from '@/lib/format';
import { useInvalidate, useRuns } from '@/lib/queries';

export default function RunsPage() {
  const can = useCan();
  const [status, setStatus] = useState('');
  const runs = useRuns({ ...(status ? { status } : {}), limit: 100 });
  const invalidate = useInvalidate();
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cancel = async (id: string) => {
    setCancelling(id);
    setError(null);
    try {
      await post(`/v1/runs/${id}/cancel`);
      await invalidate(['runs']);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo cancelar.');
    } finally {
      setCancelling(null);
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Ejecuciones"
        description={
          can('audit:read')
            ? 'Todas las ejecuciones del workspace, con estado, tokens, latencia y coste. Se actualiza cada 10 segundos.'
            : 'Tus ejecuciones, con estado, tokens, latencia y coste. Se actualiza cada 10 segundos.'
        }
      />
      <div className="w-full sm:w-56">
        <Field label="Estado" htmlFor="run-status">
          <Select id="run-status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Todos</option>
            {Object.entries(RUN_STATUS_LABEL).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {error && (
        <p role="alert" className="text-label text-danger">
          {error}
        </p>
      )}

      {runs.isPending ? (
        <LoadingRows rows={6} label="Cargando ejecuciones" />
      ) : runs.error ? (
        <ErrorState error={runs.error} onRetry={() => runs.refetch()} />
      ) : runs.data.length === 0 ? (
        <EmptyState
          title={status ? 'Sin ejecuciones con ese estado' : 'Aún no hay ejecuciones'}
          body="Cada mensaje enviado a un agente crea una ejecución."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-label [&_td]:pr-4 [&_th]:pr-4 [&_td:last-child]:pr-0 [&_th:last-child]:pr-0">
            <thead className="border-b border-line text-ink-muted">
              <tr>
                <th className="py-2 font-normal">Estado</th>
                <th className="py-2 font-normal">Agente</th>
                <th className="hidden py-2 font-normal xl:table-cell">Modelo</th>
                <th className="py-2 font-normal">Inicio</th>
                <th className="py-2 text-right font-normal">Tokens</th>
                <th className="py-2 text-right font-normal">Latencia</th>
                <th className="py-2 text-right font-normal">Coste</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {runs.data.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="py-3">
                    <div className="flex flex-col gap-1">
                      <RunStatusTag status={r.status} />
                      {r.errorCode && (
                        <span
                          className="max-w-56 text-meta text-ink-subtle"
                          title={r.errorMessage ?? undefined}
                        >
                          {ERROR_LABEL[r.errorCode] ?? r.errorCode}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-3">{r.agentName ?? '—'}</td>
                  <td className="hidden py-3 font-mono text-meta text-ink-muted xl:table-cell">
                    {r.model ?? '—'}
                  </td>
                  <td className="py-3 text-ink-muted">{formatDateTime(r.createdAt)}</td>
                  <td className="py-3 text-right tabular-nums">
                    {r.usage ? (
                      <span
                        title={
                          r.usage.tokenSource === 'estimated'
                            ? 'Estimado (el proveedor no informó tokens)'
                            : 'Informado por el proveedor'
                        }
                      >
                        {formatNumber(r.usage.inputTokens + r.usage.outputTokens)}
                        {r.usage.tokenSource === 'estimated' && (
                          <span className="text-ink-subtle"> est.</span>
                        )}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-3 text-right tabular-nums">
                    {r.usage ? formatMs(r.usage.latencyMs) : '—'}
                  </td>
                  <td className="py-3 text-right">{r.usage ? formatCost(r.usage.costUsd) : '—'}</td>
                  <td className="py-3 text-right">
                    {can('runs:cancel') &&
                      (r.status === 'queued' || r.status === 'running') &&
                      !r.cancelRequested && (
                        <Button
                          size="sm"
                          variant="quiet"
                          busy={cancelling === r.id}
                          onClick={() => cancel(r.id)}
                        >
                          Cancelar
                        </Button>
                      )}
                    {r.cancelRequested && r.status === 'running' && (
                      <span className="text-meta text-ink-subtle">Cancelando…</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
