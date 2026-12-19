'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { UsageSummaryDTO } from '@lisa/contracts';
import { useCan } from '@/components/shell';
import {
  EmptyState,
  ErrorState,
  LoadingRows,
  PageHeader,
  RunStatusTag,
  Section,
  Skeleton,
  cx,
} from '@/components/ui';
import {
  ERROR_LABEL,
  formatCost,
  formatMs,
  formatNumber,
  formatRelative,
  plural,
} from '@/lib/format';
import { useAgents, useProviders, useRuns, useUsage } from '@/lib/queries';

const PERIODS = [
  { key: '24h', label: '24 horas' },
  { key: '7d', label: '7 días' },
  { key: '30d', label: '30 días' },
] as const;

export default function ControlCenter() {
  const can = useCan();
  const [period, setPeriod] = useState<'24h' | '7d' | '30d'>('24h');
  const usage = useUsage(period, can('usage:read'));

  return (
    <div className="flex flex-col gap-10">
      <PageHeader
        title="Control Center"
        description="Estado real del workspace: ejecuciones, consumo, proveedores y límites. Los datos provienen de la base de datos de LISA."
        actions={
          can('usage:read') && (
            <div role="radiogroup" aria-label="Periodo" className="flex border border-line">
              {PERIODS.map((p) => (
                <button
                  key={p.key}
                  role="radio"
                  aria-checked={period === p.key}
                  onClick={() => setPeriod(p.key)}
                  className={cx(
                    'h-9 px-4 text-label whitespace-nowrap transition-colors',
                    period === p.key ? 'bg-raised text-ink' : 'text-ink-muted hover:text-ink',
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
          )
        }
      />

      {can('usage:read') && (
        <>
          {usage.isPending ? (
            <Skeleton className="h-28 w-full" />
          ) : usage.error ? (
            <ErrorState error={usage.error} onRetry={() => usage.refetch()} />
          ) : (
            <UsageLedger u={usage.data} />
          )}
        </>
      )}

      <div className="grid gap-10 xl:grid-cols-[1.6fr_1fr]">
        <RecentRuns />
        <div className="flex flex-col gap-10">
          {usage.data && <Limits u={usage.data} />}
          <ProvidersHealth />
        </div>
      </div>

      {usage.data && usage.data.byAgent.length > 0 && <ByAgent u={usage.data} />}
    </div>
  );
}

function UsageLedger({ u }: { u: UsageSummaryDTO }) {
  const runs = Object.values(u.runsByStatus).reduce((a, b) => a + b, 0);
  const failed = (u.runsByStatus.failed ?? 0) + (u.runsByStatus.timed_out ?? 0);
  const tokens = u.totals.inputTokens + u.totals.outputTokens;
  const cells: Array<{ label: string; value: string; note?: string }> = [
    {
      label: 'Ejecuciones',
      value: formatNumber(runs),
      note: failed ? `${plural(failed, 'con error', 'con error')}` : 'Sin errores',
    },
    {
      label: 'Tokens',
      value: formatNumber(tokens),
      note:
        u.totals.estimatedTokenRuns > 0
          ? `${plural(u.totals.estimatedTokenRuns, 'ejecución', 'ejecuciones')} con tokens estimados`
          : `Entrada ${formatNumber(u.totals.inputTokens)}, salida ${formatNumber(u.totals.outputTokens)}`,
    },
    {
      label: 'Coste',
      value: formatCost(u.totals.costUsd),
      note:
        u.totals.runsWithoutPricing > 0
          ? `${plural(u.totals.runsWithoutPricing, 'ejecución', 'ejecuciones')} sin tarifa declarada`
          : 'Según tarifas declaradas',
    },
    {
      label: 'Latencia mediana',
      value: formatMs(u.totals.p50LatencyMs),
      note:
        u.totals.p95LatencyMs === null
          ? 'Sin ejecuciones medidas'
          : `p95 ${formatMs(u.totals.p95LatencyMs)} en ${plural(u.totals.measuredRuns, 'ejecución medida', 'ejecuciones medidas')}`,
    },
  ];
  return (
    <dl className="grid grid-cols-1 border-y border-line sm:grid-cols-2 lg:grid-cols-4">
      {cells.map((c, i) => (
        <div
          key={c.label}
          className={cx(
            'flex flex-col gap-1 py-5 sm:px-6',
            i > 0 && 'border-t border-line sm:border-t-0 lg:border-l',
            i === 2 && 'sm:border-l-0 lg:border-l',
            i % 2 === 1 && 'sm:border-l',
          )}
        >
          <dt className="text-label text-ink-muted">{c.label}</dt>
          <dd className="truncate text-[1.75rem] leading-9 font-extralight tabular-nums">
            {c.value}
          </dd>
          {c.note && <dd className="text-meta text-ink-subtle">{c.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

function Meter({ label, used, max }: { label: string; used: number; max: number }) {
  const pct = max > 0 ? Math.min(100, (used / max) * 100) : 0;
  const tone = pct >= 90 ? 'bg-danger' : pct >= 70 ? 'bg-warning' : 'bg-action';
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3 text-label">
        <span className="text-ink-muted">{label}</span>
        <span className="tabular-nums">
          {formatNumber(used)} <span className="text-ink-subtle">de {formatNumber(max)}</span>
        </span>
      </div>
      <div
        className="h-1 w-full bg-raised"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={used}
      >
        <div className={cx('h-full', tone)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function Limits({ u }: { u: UsageSummaryDTO }) {
  return (
    <Section
      title="Límites de hoy"
      aside={<span className="text-meta text-ink-subtle">Día UTC</span>}
    >
      <div className="flex flex-col gap-5 border border-line p-5">
        <Meter label="Ejecuciones" used={u.limits.runsToday} max={u.limits.maxRunsPerDay} />
        <Meter label="Tokens" used={u.limits.tokensToday} max={u.limits.maxTokensPerDay} />
        <p className="text-meta text-ink-subtle">
          Al llegar al límite, LISA rechaza nuevas ejecuciones hasta el día siguiente.
        </p>
      </div>
    </Section>
  );
}

function RecentRuns() {
  const runs = useRuns({ limit: 10 });
  return (
    <Section
      title="Ejecuciones recientes"
      aside={
        <Link href="/runs" className="text-label text-accent hover:underline">
          Ver todas
        </Link>
      }
    >
      {runs.isPending ? (
        <LoadingRows rows={5} />
      ) : runs.error ? (
        <ErrorState error={runs.error} onRetry={() => runs.refetch()} />
      ) : runs.data.length === 0 ? (
        <EmptyState
          title="Aún no hay ejecuciones"
          body="Publica un agente y conversa con él desde Agent Studio para ver aquí cada ejecución."
          action={
            <Link href="/agents" className="text-label text-accent hover:underline">
              Ir a Agent Studio
            </Link>
          }
        />
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {runs.data.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
              <RunStatusTag status={r.status} />
              <span className="min-w-0 flex-1 truncate">{r.agentName ?? 'Agente'}</span>
              <span className="font-mono text-meta text-ink-subtle">{r.model ?? '—'}</span>
              <span className="w-24 text-right text-meta text-ink-subtle tabular-nums">
                {r.usage
                  ? formatMs(r.usage.latencyMs)
                  : r.errorCode
                    ? ERROR_LABEL[r.errorCode]
                      ? 'Error'
                      : r.errorCode
                    : '—'}
              </span>
              <span className="w-28 text-right text-meta text-ink-subtle">
                {formatRelative(r.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function ProvidersHealth() {
  const can = useCan();
  const providers = useProviders();
  if (!can('providers:read')) return null;
  return (
    <Section
      title="Proveedores"
      aside={
        <Link href="/models" className="text-label text-accent hover:underline">
          Model Hub
        </Link>
      }
    >
      {providers.isPending ? (
        <LoadingRows rows={2} />
      ) : providers.error ? (
        <ErrorState error={providers.error} onRetry={() => providers.refetch()} />
      ) : providers.data.length === 0 ? (
        <EmptyState
          title="Sin proveedores"
          body="Agrega un proveedor en Model Hub para que los agentes puedan responder."
        />
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {providers.data.map((p) => (
            <li key={p.id} className="flex flex-col gap-1 py-3">
              <div className="flex items-center justify-between gap-3">
                <span className="truncate">{p.name}</span>
                <span
                  className={cx(
                    'text-label',
                    !p.enabled
                      ? 'text-ink-subtle'
                      : !p.lastTest
                        ? 'text-ink-muted'
                        : p.lastTest.ok
                          ? 'text-success'
                          : 'text-danger',
                  )}
                >
                  {!p.enabled
                    ? 'Deshabilitado'
                    : !p.lastTest
                      ? 'Sin probar'
                      : p.lastTest.ok
                        ? 'Conexión correcta'
                        : 'Falló la prueba'}
                </span>
              </div>
              <span className="flex flex-wrap justify-between gap-x-3 text-meta text-ink-subtle">
                <span className="truncate">
                  {p.simulated ? 'Simulado, sin red' : (p.baseUrl ?? '')}
                </span>
                {p.lastTest && <span>Probado {formatRelative(p.lastTest.at)}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function ByAgent({ u }: { u: UsageSummaryDTO }) {
  const agents = useAgents();
  const total = Math.max(1, ...u.byAgent.map((a) => a.tokens));
  return (
    <Section title="Consumo por agente">
      <table className="w-full text-left">
        <thead className="border-b border-line text-label text-ink-muted">
          <tr>
            <th className="py-2 font-normal">Agente</th>
            <th className="py-2 text-right font-normal">Ejecuciones</th>
            <th className="hidden py-2 font-normal md:table-cell md:pl-6">Tokens</th>
            <th className="py-2 text-right font-normal">Coste</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {u.byAgent.map((a) => (
            <tr key={a.agentId}>
              <td className="py-3">
                {agents.data?.some((x) => x.id === a.agentId) ? (
                  <Link href={`/agents/${a.agentId}`} className="hover:text-accent">
                    {a.agentName}
                  </Link>
                ) : (
                  a.agentName
                )}
              </td>
              <td className="py-3 text-right tabular-nums">{formatNumber(a.runs)}</td>
              <td className="hidden py-3 md:table-cell md:pl-6">
                <div className="flex items-center gap-3">
                  <div className="h-1 flex-1 bg-raised">
                    <div
                      className="h-full bg-action"
                      style={{ width: `${(a.tokens / total) * 100}%` }}
                    />
                  </div>
                  <span className="w-24 text-right text-label tabular-nums">
                    {formatNumber(a.tokens)}
                  </span>
                </div>
              </td>
              <td className="py-3 text-right text-label">{formatCost(a.costUsd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}
