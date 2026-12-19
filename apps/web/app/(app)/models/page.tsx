'use client';

import { KeyRound, Plug, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { ModelDTO, ProviderDTO } from '@lisa/contracts';
import { useCan } from '@/components/shell';
import {
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingRows,
  Notice,
  PageHeader,
  Section,
  Select,
  SimulatedTag,
  Tag,
  cx,
} from '@/components/ui';
import { ApiError, del, patch, post, put } from '@/lib/api';
import { formatDateTime, formatMs, formatNumber, formatRelative } from '@/lib/format';
import { qk, useInvalidate, useMe, useModels, useProviders } from '@/lib/queries';

interface TestResult {
  ok: boolean;
  message: string;
  detectedModels: string[];
  latencyMs: number;
}

const errMsg = (err: unknown, fallback: string) =>
  err instanceof ApiError ? err.message : fallback;

export default function ModelHubPage() {
  const can = useCan();
  const providers = useProviders();
  const models = useModels();
  const [adding, setAdding] = useState(false);

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Model Hub"
        description="Proveedores y catálogo de modelos del workspace. Las claves se cifran en el servidor y nunca vuelven al navegador: solo se pueden reemplazar."
        actions={
          can('providers:write') && (
            <Button
              variant="primary"
              icon={<Plus className="size-4" aria-hidden />}
              onClick={() => setAdding(true)}
            >
              Agregar proveedor
            </Button>
          )
        }
      />

      {providers.isPending ? (
        <LoadingRows rows={3} label="Cargando proveedores" />
      ) : providers.error ? (
        <ErrorState error={providers.error} onRetry={() => providers.refetch()} />
      ) : providers.data.length === 0 ? (
        <EmptyState
          title="Sin proveedores"
          body="Agrega un proveedor compatible con la API de OpenAI (por ejemplo, un servidor propio o un servicio externo autorizado) para que los agentes puedan responder."
        />
      ) : (
        <div className="flex flex-col gap-10">
          {providers.data.map((p) => (
            <ProviderCard
              key={p.id}
              p={p}
              models={(models.data ?? []).filter((m) => m.providerId === p.id)}
            />
          ))}
        </div>
      )}

      <AddProviderDialog open={adding} onOpenChange={setAdding} />
    </div>
  );
}

function ProviderCard({ p, models }: { p: ProviderDTO; models: ModelDTO[] }) {
  const can = useCan();
  const invalidate = useInvalidate();
  const [keyOpen, setKeyOpen] = useState(false);
  const [declareOpen, setDeclareOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<TestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toImport, setToImport] = useState<string[]>([]);

  const refresh = () => Promise.all([invalidate(qk.providers), invalidate(qk.models)]);

  const runTest = async () => {
    setTesting(true);
    setError(null);
    try {
      const r = await post<TestResult>(`/v1/providers/${p.id}/test`);
      setTest(r);
      setToImport([]);
      await invalidate(qk.providers);
    } catch (err) {
      setError(errMsg(err, 'No se pudo probar la conexión.'));
    } finally {
      setTesting(false);
    }
  };

  const act = async (key: string, fn: () => Promise<unknown>, fallback: string) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      await refresh();
    } catch (err) {
      setError(errMsg(err, fallback));
    } finally {
      setBusy(null);
    }
  };

  const catalogIds = new Set(models.map((m) => m.modelId));
  const importable = (test?.detectedModels ?? []).filter((id) => !catalogIds.has(id));

  return (
    <section aria-label={p.name} className="flex flex-col border border-line">
      <header className="flex flex-col gap-4 border-b border-line p-5 md:flex-row md:items-start md:justify-between">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-section font-light">{p.name}</h2>
            {p.simulated && <SimulatedTag />}
            {!p.enabled && <Tag>Deshabilitado</Tag>}
          </div>
          <p className="text-meta text-ink-subtle">
            {p.kind === 'mock'
              ? 'Proveedor simulado, sin red ni coste.'
              : 'Compatible con la API de OpenAI'}
          </p>
          {p.baseUrl && <p className="truncate font-mono text-meta text-ink-muted">{p.baseUrl}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {can('providers:test') && (
            <Button
              size="sm"
              busy={testing}
              icon={<Plug className="size-3.5" aria-hidden />}
              onClick={runTest}
            >
              Probar conexión
            </Button>
          )}
          {can('providers:write') && (
            <Button
              size="sm"
              variant="quiet"
              busy={busy === 'toggle'}
              onClick={() =>
                act(
                  'toggle',
                  () => patch(`/v1/providers/${p.id}`, { enabled: !p.enabled }),
                  'No se pudo actualizar.',
                )
              }
            >
              {p.enabled ? 'Deshabilitar' : 'Habilitar'}
            </Button>
          )}
        </div>
      </header>

      <div className="grid gap-px bg-line md:grid-cols-2">
        {p.kind !== 'mock' && (
          <div className="flex flex-col gap-3 bg-canvas p-5">
            <h3 className="text-label font-medium">Credencial</h3>
            {p.credential.configured ? (
              <p className="text-label text-ink-muted">
                Configurada. Actualizada {formatDateTime(p.credential.updatedAt)}.
              </p>
            ) : (
              <p className="text-label text-ink-muted">
                Sin clave. Algunos servidores locales no la requieren.
              </p>
            )}
            {can('providers:write') && (
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  icon={<KeyRound className="size-3.5" aria-hidden />}
                  onClick={() => setKeyOpen(true)}
                >
                  {p.credential.configured ? 'Reemplazar clave' : 'Configurar clave'}
                </Button>
                {p.credential.configured && (
                  <Button
                    size="sm"
                    variant="danger"
                    busy={busy === 'delkey'}
                    onClick={() =>
                      act(
                        'delkey',
                        () => del(`/v1/providers/${p.id}/credential`),
                        'No se pudo eliminar la clave.',
                      )
                    }
                  >
                    Eliminar clave
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
        <div
          className={cx('flex flex-col gap-3 bg-canvas p-5', p.kind === 'mock' && 'md:col-span-2')}
        >
          <h3 className="text-label font-medium">Última prueba</h3>
          {test ? (
            <p className={cx('text-label', test.ok ? 'text-success' : 'text-danger')}>
              {test.message} <span className="text-ink-subtle">({formatMs(test.latencyMs)})</span>
            </p>
          ) : p.lastTest ? (
            <p className={cx('text-label', p.lastTest.ok ? 'text-success' : 'text-danger')}>
              {p.lastTest.message ?? (p.lastTest.ok ? 'Correcta' : 'Fallida')}{' '}
              <span className="text-ink-subtle">({formatRelative(p.lastTest.at)})</span>
            </p>
          ) : (
            <p className="text-label text-ink-muted">
              Nunca probado. La prueba consulta la lista de modelos y no genera tokens.
            </p>
          )}
        </div>
      </div>

      {error && (
        <div className="border-t border-line p-4">
          <Notice tone="danger">{error}</Notice>
        </div>
      )}

      {importable.length > 0 && can('providers:write') && (
        <div className="flex flex-col gap-3 border-t border-line p-5">
          <h3 className="text-label font-medium">Modelos informados por el proveedor</h3>
          <ul className="grid max-h-60 gap-1 overflow-y-auto sm:grid-cols-2">
            {importable.map((id) => (
              <li key={id}>
                <label className="flex items-center gap-2 py-1 font-mono text-meta">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--color-brand-hover)]"
                    checked={toImport.includes(id)}
                    onChange={(e) =>
                      setToImport((s) =>
                        e.target.checked ? [...s, id] : s.filter((x) => x !== id),
                      )
                    }
                  />
                  {id}
                </label>
              </li>
            ))}
          </ul>
          <Button
            size="sm"
            variant="primary"
            className="self-start"
            disabled={toImport.length === 0 || toImport.length > 50}
            busy={busy === 'import'}
            onClick={() =>
              act(
                'import',
                async () => {
                  await post(`/v1/providers/${p.id}/models/import`, { modelIds: toImport });
                  setToImport([]);
                },
                'No se pudieron importar los modelos.',
              )
            }
          >
            Importar {toImport.length || ''} al catálogo
          </Button>
          <p className="text-meta text-ink-subtle">
            Se importan con capacidades conservadoras (texto y streaming) y sin tarifa. Declara la
            tarifa para ver costes.
          </p>
        </div>
      )}

      <div className="flex flex-col gap-3 border-t border-line p-5">
        <Section
          title="Catálogo"
          aside={
            can('providers:write') && (
              <Button
                size="sm"
                variant="quiet"
                icon={<Plus className="size-3.5" aria-hidden />}
                onClick={() => setDeclareOpen(true)}
              >
                Declarar modelo
              </Button>
            )
          }
        >
          {models.length === 0 ? (
            <p className="text-label text-ink-subtle">
              Sin modelos. Prueba la conexión para detectarlos o decláralos manualmente.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-label [&_td]:pr-4 [&_th]:pr-4 [&_td:last-child]:pr-0 [&_th:last-child]:pr-0">
                <thead className="border-b border-line text-ink-muted">
                  <tr>
                    <th className="py-2 font-normal">Modelo</th>
                    <th className="py-2 font-normal">Origen</th>
                    <th className="py-2 font-normal">Contexto</th>
                    <th className="py-2 font-normal">Tarifa (US$ por millón)</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {models.map((m) => (
                    <tr key={m.id}>
                      <td className="py-2.5">
                        <div className="flex flex-col">
                          <span>{m.displayName}</span>
                          {m.displayName !== m.modelId && (
                            <span className="font-mono text-meta text-ink-subtle">{m.modelId}</span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 text-ink-muted">
                        {m.source === 'detected' ? 'Detectado' : 'Declarado'}
                      </td>
                      <td className="py-2.5 text-ink-muted tabular-nums">
                        {m.contextWindow ? formatNumber(m.contextWindow) : '—'}
                      </td>
                      <td className="py-2.5 text-ink-muted">
                        {m.pricing ? (
                          <span
                            title={`Fuente: ${m.pricing.source}. Vigente desde ${m.pricing.effectiveDate}.`}
                          >
                            {m.pricing.inputPerMTokUsd} entrada, {m.pricing.outputPerMTokUsd} salida
                          </span>
                        ) : (
                          <span className="text-warning">Sin tarifa</span>
                        )}
                      </td>
                      <td className="py-2.5 text-right">
                        {can('providers:write') && (
                          <button
                            onClick={() =>
                              act(
                                `del-${m.id}`,
                                () => del(`/v1/models/${m.id}`),
                                'No se pudo quitar el modelo.',
                              )
                            }
                            aria-label={`Quitar ${m.displayName} del catálogo`}
                            className="p-1 text-ink-subtle hover:text-danger disabled:opacity-50"
                            disabled={busy === `del-${m.id}`}
                          >
                            <Trash2 className="size-4" aria-hidden />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      </div>

      <CredentialDialog open={keyOpen} onOpenChange={setKeyOpen} provider={p} onDone={refresh} />
      <DeclareModelDialog
        open={declareOpen}
        onOpenChange={setDeclareOpen}
        provider={p}
        onDone={refresh}
      />
    </section>
  );
}

function CredentialDialog({
  open,
  onOpenChange,
  provider,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  provider: ProviderDTO;
  onDone: () => Promise<unknown>;
}) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = (v: boolean) => {
    onOpenChange(v);
    if (!v) {
      setKey('');
      setError(null);
    }
  };
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await put(`/v1/providers/${provider.id}/credential`, { apiKey: key });
      setKey('');
      await onDone();
      close(false);
    } catch (err) {
      setError(errMsg(err, 'No se pudo guardar la clave.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={provider.credential.configured ? 'Reemplazar clave' : 'Configurar clave'}
      description="La clave se cifra en el servidor (AES-256-GCM). No se puede volver a ver: solo reemplazar o eliminar."
      footer={
        <>
          <Button variant="quiet" onClick={() => close(false)}>
            Cancelar
          </Button>
          <Button variant="primary" busy={busy} disabled={!key.trim()} onClick={submit}>
            Guardar clave
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Clave de API" htmlFor="api-key">
          <Input
            id="api-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={key}
            maxLength={4096}
            onChange={(e) => setKey(e.target.value)}
          />
        </Field>
        {error && (
          <p role="alert" className="text-label text-danger">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

function AddProviderDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const me = useMe();
  const invalidate = useInvalidate();
  const [kind, setKind] = useState<'openai_compatible' | 'mock'>('openai_compatible');
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const urlValid = kind === 'mock' || /^https?:\/\/\S+$/.test(baseUrl.trim());
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await post(
        '/v1/providers',
        kind === 'mock'
          ? { kind, name: name.trim() }
          : { kind, name: name.trim(), baseUrl: baseUrl.trim() },
      );
      await Promise.all([invalidate(qk.providers), invalidate(qk.models)]);
      onOpenChange(false);
      setName('');
      setBaseUrl('');
    } catch (err) {
      setError(errMsg(err, 'No se pudo agregar el proveedor.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Agregar proveedor"
      footer={
        <>
          <Button variant="quiet" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!name.trim() || !urlValid}
            onClick={submit}
          >
            Agregar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <Field label="Tipo" htmlFor="prov-kind">
          <Select
            id="prov-kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as typeof kind)}
          >
            <option value="openai_compatible">Compatible con OpenAI (HTTP)</option>
            {me.data?.mockProviderEnabled && (
              <option value="mock">Simulado (mock, solo desarrollo)</option>
            )}
          </Select>
        </Field>
        <Field label="Nombre" htmlFor="prov-name">
          <Input
            id="prov-name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        {kind === 'openai_compatible' && (
          <Field
            label="URL base"
            htmlFor="prov-url"
            hint="Incluye la versión de la API, por ejemplo https://servidor/v1. Las direcciones internas se rechazan salvo que el entorno lo permita."
            error={baseUrl && !urlValid ? 'Introduce una URL http(s) válida.' : null}
          >
            <Input
              id="prov-url"
              className="font-mono"
              value={baseUrl}
              maxLength={500}
              onChange={(e) => setBaseUrl(e.target.value)}
            />
          </Field>
        )}
        {error && (
          <p role="alert" className="text-label text-danger">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

const CAPS = [
  ['text', 'Texto'],
  ['streaming', 'Streaming'],
  ['vision', 'Visión'],
  ['audio', 'Audio'],
  ['structuredOutput', 'Salida estructurada'],
  ['toolCalling', 'Herramientas'],
  ['embeddings', 'Embeddings'],
] as const;

function DeclareModelDialog({
  open,
  onOpenChange,
  provider,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  provider: ProviderDTO;
  onDone: () => Promise<unknown>;
}) {
  const [modelId, setModelId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [caps, setCaps] = useState<Record<string, boolean>>({ text: true, streaming: true });
  const [ctx, setCtx] = useState('');
  const [maxOut, setMaxOut] = useState('');
  const [withPricing, setWithPricing] = useState(false);
  const [pin, setPin] = useState('');
  const [pout, setPout] = useState('');
  const [pdate, setPdate] = useState(new Date().toISOString().slice(0, 10));
  const [psource, setPsource] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const intOrNull = (s: string) => (s.trim() === '' ? null : Math.round(Number(s)));
  const pricingValid =
    !withPricing ||
    (Number(pin) >= 0 &&
      Number(pout) >= 0 &&
      pin !== '' &&
      pout !== '' &&
      psource.trim() &&
      /^\d{4}-\d{2}-\d{2}$/.test(pdate));
  const valid = modelId.trim() && displayName.trim() && pricingValid;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await post(`/v1/providers/${provider.id}/models`, {
        modelId: modelId.trim(),
        displayName: displayName.trim(),
        capabilities: Object.fromEntries(CAPS.map(([k]) => [k, Boolean(caps[k])])),
        contextWindow: intOrNull(ctx),
        maxOutputTokens: intOrNull(maxOut),
        pricing: withPricing
          ? {
              inputPerMTokUsd: Number(pin),
              outputPerMTokUsd: Number(pout),
              effectiveDate: pdate,
              source: psource.trim(),
            }
          : null,
        enabled: true,
      });
      await onDone();
      onOpenChange(false);
    } catch (err) {
      setError(errMsg(err, 'No se pudo declarar el modelo.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Declarar modelo"
      description="Para modelos que el proveedor no lista o para registrar su tarifa. Si el identificador ya existe, se actualiza."
      footer={
        <>
          <Button variant="quiet" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button variant="primary" busy={busy} disabled={!valid} onClick={submit}>
            Guardar modelo
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            label="Identificador del modelo"
            htmlFor="dm-id"
            hint="Exactamente como lo espera el proveedor."
          >
            <Input
              id="dm-id"
              className="font-mono"
              value={modelId}
              maxLength={200}
              onChange={(e) => setModelId(e.target.value)}
            />
          </Field>
          <Field label="Nombre visible" htmlFor="dm-name">
            <Input
              id="dm-name"
              value={displayName}
              maxLength={120}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </Field>
          <Field label="Ventana de contexto (tokens)" htmlFor="dm-ctx">
            <Input
              id="dm-ctx"
              type="number"
              min={1}
              value={ctx}
              onChange={(e) => setCtx(e.target.value)}
            />
          </Field>
          <Field label="Máximo de salida (tokens)" htmlFor="dm-out">
            <Input
              id="dm-out"
              type="number"
              min={1}
              value={maxOut}
              onChange={(e) => setMaxOut(e.target.value)}
            />
          </Field>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-label font-medium">Capacidades declaradas</legend>
          <div className="grid grid-cols-2 gap-2">
            {CAPS.map(([k, l]) => (
              <label key={k} className="flex items-center gap-2 text-label">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--color-brand-hover)]"
                  checked={Boolean(caps[k])}
                  onChange={(e) => setCaps((c) => ({ ...c, [k]: e.target.checked }))}
                />
                {l}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex items-center gap-2 text-label">
          <input
            type="checkbox"
            className="size-4 accent-[var(--color-brand-hover)]"
            checked={withPricing}
            onChange={(e) => setWithPricing(e.target.checked)}
          />
          Declarar tarifa
        </label>
        {withPricing && (
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Entrada (US$ por millón)" htmlFor="dm-pin">
              <Input
                id="dm-pin"
                type="number"
                min={0}
                step="any"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
              />
            </Field>
            <Field label="Salida (US$ por millón)" htmlFor="dm-pout">
              <Input
                id="dm-pout"
                type="number"
                min={0}
                step="any"
                value={pout}
                onChange={(e) => setPout(e.target.value)}
              />
            </Field>
            <Field label="Vigente desde" htmlFor="dm-pdate">
              <Input
                id="dm-pdate"
                type="date"
                value={pdate}
                onChange={(e) => setPdate(e.target.value)}
              />
            </Field>
            <Field
              label="Fuente"
              htmlFor="dm-psrc"
              hint="Dónde consta la tarifa (página de precios, contrato)."
            >
              <Input
                id="dm-psrc"
                value={psource}
                maxLength={300}
                onChange={(e) => setPsource(e.target.value)}
              />
            </Field>
          </div>
        )}
        {error && (
          <p role="alert" className="text-label text-danger">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
