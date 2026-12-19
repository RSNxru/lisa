'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Archive,
  ArchiveRestore,
  Copy,
  MessageSquarePlus,
  RotateCcw,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Tabs } from 'radix-ui';
import { useEffect, useMemo, useState } from 'react';
import type { AgentDetail, ConversationDTO } from '@lisa/contracts';
import type { AgentConfig } from '@lisa/domain';
import { SLUG_RE, publishBlockers } from '@lisa/domain';
import { Chat } from '@/components/chat';
import { useCan } from '@/components/shell';
import {
  AppearancePanel,
  InstructionsPanel,
  MemoryPanel,
  ModelPanel,
  PersonalityPanel,
  PhasePanel,
  ProfilePanel,
  type Patch,
} from '@/components/studio-panels';
import {
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingRows,
  Notice,
  Section,
  Skeleton,
  Tag,
  Textarea,
  cx,
} from '@/components/ui';
import { ApiError, get, post } from '@/lib/api';
import { formatDateTime, formatRelative } from '@/lib/format';
import { slugify } from '@/lib/slug';
import {
  qk,
  useAgent,
  useConversations,
  useModels,
  useProviders,
  usePublish,
  usePublishedSimulated,
  useSaveDraft,
  useSystemPrompt,
  useVersions,
} from '@/lib/queries';

const TABS = [
  { v: 'perfil', l: 'Perfil' },
  { v: 'personalidad', l: 'Personalidad' },
  { v: 'modelo', l: 'Modelo' },
  { v: 'instrucciones', l: 'Instrucciones' },
  { v: 'memoria', l: 'Memoria' },
  { v: 'conocimiento', l: 'Conocimiento' },
  { v: 'herramientas', l: 'Herramientas' },
  { v: 'voz', l: 'Voz' },
  { v: 'apariencia', l: 'Apariencia' },
] as const;

const canonical = (c: AgentConfig) => JSON.stringify(c);

export default function AgentStudioPage() {
  const { id } = useParams<{ id: string }>();
  const agent = useAgent(id);

  if (agent.isPending) {
    return (
      <div className="flex flex-col gap-6" role="status" aria-label="Cargando agente">
        <Skeleton className="h-10 w-80" />
        <Skeleton className="h-[480px] w-full" />
      </div>
    );
  }
  if (agent.error) {
    return (
      <div className="flex flex-col gap-4">
        <BackLink />
        {agent.error instanceof ApiError && agent.error.status === 404 ? (
          <EmptyState
            title="Agente no encontrado"
            body="No existe o no pertenece a este workspace."
          />
        ) : (
          <ErrorState error={agent.error} onRetry={() => agent.refetch()} />
        )}
      </div>
    );
  }
  return <Studio agent={agent.data} key={agent.data.id} />;
}

function BackLink() {
  return (
    <Link
      href="/agents"
      className="inline-flex items-center gap-1.5 self-start text-label text-ink-muted hover:text-ink"
    >
      <ArrowLeft className="size-4" aria-hidden />
      Agentes
    </Link>
  );
}

function Studio({ agent }: { agent: AgentDetail }) {
  const can = useCan();
  const qc = useQueryClient();
  const canWrite = can('agents:write') && agent.status === 'active';
  const canPublish = can('agents:publish') && agent.status === 'active';
  const providers = useProviders();
  const models = useModels();

  // Borrador local: compartido por todas las pestañas (cambiar de pestaña no pierde datos).
  const [config, setConfig] = useState<AgentConfig>(agent.draftConfig);
  const [baseRevision, setBaseRevision] = useState(agent.draftRevision);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [view, setView] = useState<'editar' | 'probar'>('editar');
  const [tab, setTab] = useState<string>('perfil');
  const [publishOpen, setPublishOpen] = useState(false);
  const [dupOpen, setDupOpen] = useState(false);

  const dirty = canonical(config) !== canonical(agent.draftConfig);
  const blockers = useMemo(() => publishBlockers(config), [config]);
  const save = useSaveDraft(agent.id);
  const publish = usePublish(agent.id);

  // Si llega una revisión nueva del servidor y no hay cambios locales, se adopta.
  useEffect(() => {
    if (!dirty && agent.draftRevision !== baseRevision) {
      setConfig(agent.draftConfig);
      setBaseRevision(agent.draftRevision);
    }
  }, [agent.draftConfig, agent.draftRevision, baseRevision, dirty]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const patch: Patch = (fn) =>
    setConfig((prev) => {
      const next = structuredClone(prev);
      fn(next);
      return next;
    });

  const handleError = (err: unknown) => {
    if (err instanceof ApiError && err.code === 'revision_conflict') {
      setConflict(true);
      setError(null);
    } else {
      setError(err instanceof ApiError ? err.message : 'No se pudo completar la acción.');
    }
  };

  const doSave = async (): Promise<AgentDetail | null> => {
    setError(null);
    try {
      const saved = await save.mutateAsync({ revision: baseRevision, config });
      setConfig(saved.draftConfig);
      setBaseRevision(saved.draftRevision);
      setSavedAt(new Date().toISOString());
      return saved;
    } catch (err) {
      handleError(err);
      return null;
    }
  };

  const doPublish = async (note: string) => {
    let revision = baseRevision;
    if (dirty) {
      const saved = await doSave();
      if (!saved) return;
      revision = saved.draftRevision;
    }
    try {
      const res = await publish.mutateAsync({
        revision,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      setBaseRevision(res.agent.draftRevision);
      setPublishOpen(false);
      setError(null);
    } catch (err) {
      handleError(err);
    }
  };

  const loadServerVersion = async () => {
    const fresh = await qc.fetchQuery({
      queryKey: qk.agent(agent.id),
      queryFn: () => get<AgentDetail>(`/v1/agents/${agent.id}`),
    });
    setConfig(fresh.draftConfig);
    setBaseRevision(fresh.draftRevision);
    setConflict(false);
  };

  const setArchived = async (archived: boolean) => {
    try {
      const updated = await post<AgentDetail>(
        `/v1/agents/${agent.id}/${archived ? 'archive' : 'unarchive'}`,
      );
      qc.setQueryData(qk.agent(agent.id), updated);
      void qc.invalidateQueries({ queryKey: ['agents'] });
    } catch (err) {
      handleError(err);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <BackLink />

      <header className="flex flex-col gap-5 border-b border-line pb-6 xl:flex-row xl:items-end xl:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <span
            aria-hidden
            className="flex size-14 shrink-0 items-center justify-center border border-brand/70 bg-accent-soft text-[1.0625rem] text-accent"
          >
            {agent.initials}
          </span>
          <div className="flex min-w-0 flex-col gap-1.5">
            <h1 className="truncate text-title font-light">{agent.name}</h1>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-meta text-ink-subtle">{agent.slug}</span>
              {agent.status === 'archived' ? (
                <Tag>Archivado</Tag>
              ) : agent.published ? (
                <Tag tone="brand">Publicado v{agent.published.version}</Tag>
              ) : (
                <Tag>Sin publicar</Tag>
              )}
              {agent.hasUnpublishedChanges && agent.published && !dirty && (
                <Tag tone="warning">Borrador distinto de la versión publicada</Tag>
              )}
              {dirty && <Tag tone="warning">Cambios sin guardar</Tag>}
              {!dirty && savedAt && (
                <span className="text-meta text-ink-subtle">
                  Guardado {formatRelative(savedAt)}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Modo" className="mr-2 flex border border-line">
            {(['editar', 'probar'] as const).map((v) => (
              <button
                key={v}
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={cx(
                  'h-10 px-4 text-label',
                  view === v ? 'bg-raised text-ink' : 'text-ink-muted hover:text-ink',
                )}
              >
                {v === 'editar' ? 'Editar' : 'Probar'}
              </button>
            ))}
          </div>
          {canWrite && (
            <Button onClick={doSave} busy={save.isPending} disabled={!dirty || conflict}>
              Guardar borrador
            </Button>
          )}
          {canPublish && (
            <Button
              variant="primary"
              onClick={() => setPublishOpen(true)}
              disabled={
                conflict ||
                blockers.length > 0 ||
                (!dirty && !agent.hasUnpublishedChanges && Boolean(agent.published))
              }
              title={
                blockers.length ? 'Resuelve los pendientes del inspector para publicar' : undefined
              }
            >
              Publicar
            </Button>
          )}
        </div>
      </header>

      {conflict && (
        <Notice tone="warning">
          <div className="flex flex-col gap-2">
            <span>
              <strong>Otra sesión guardó este agente.</strong> Para no sobrescribir su trabajo,
              carga la versión actual. Tus cambios locales no guardados se descartarán.
            </span>
            <Button size="sm" className="self-start" onClick={loadServerVersion}>
              Cargar versión actual
            </Button>
          </div>
        </Notice>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      {agent.status === 'archived' && (
        <Notice>Este agente está archivado: no admite cambios ni conversaciones nuevas.</Notice>
      )}

      {view === 'editar' ? (
        <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_360px]">
          <Tabs.Root value={tab} onValueChange={setTab} className="flex min-w-0 flex-col gap-6">
            <Tabs.List
              aria-label="Secciones del agente"
              className="flex gap-1 overflow-x-auto border-b border-line [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {TABS.map((t) => (
                <Tabs.Trigger
                  key={t.v}
                  value={t.v}
                  className="relative h-10 shrink-0 px-3 text-label text-ink-muted hover:text-ink data-[state=active]:text-ink data-[state=active]:after:absolute data-[state=active]:after:inset-x-0 data-[state=active]:after:-bottom-px data-[state=active]:after:h-0.5 data-[state=active]:after:bg-brand-hover"
                >
                  {t.l}
                </Tabs.Trigger>
              ))}
            </Tabs.List>
            <fieldset disabled={!canWrite} className="min-w-0 disabled:opacity-80">
              <legend className="sr-only">Configuración del agente</legend>
              <Tabs.Content value="perfil">
                <ProfilePanel c={config} patch={patch} />
              </Tabs.Content>
              <Tabs.Content value="personalidad">
                <PersonalityPanel c={config} patch={patch} />
              </Tabs.Content>
              <Tabs.Content value="modelo">
                <ModelPanel
                  c={config}
                  patch={patch}
                  providers={providers.data}
                  models={models.data}
                  canSeeProviders={can('providers:read')}
                />
              </Tabs.Content>
              <Tabs.Content value="instrucciones">
                <InstructionsPanel c={config} patch={patch} />
              </Tabs.Content>
              <Tabs.Content value="memoria">
                <MemoryPanel c={config} patch={patch} />
              </Tabs.Content>
              <Tabs.Content value="conocimiento">
                <PhasePanel
                  phase="Fase 2"
                  title="Conocimiento con citas"
                  body="Colecciones de documentos con ingesta, búsqueda híbrida y citas verificables. Hasta entonces este agente responde solo con su configuración y la conversación."
                />
              </Tabs.Content>
              <Tabs.Content value="herramientas">
                <PhasePanel
                  phase="Fase 3"
                  title="Herramientas tipadas y aprobaciones"
                  body="Registro de herramientas con permisos, aprobación humana y auditoría. Este agente no tiene herramientas: no puede ejecutar acciones externas."
                />
              </Tabs.Content>
              <Tabs.Content value="voz">
                <PhasePanel
                  phase="Fase 5"
                  title="Voz"
                  body="Síntesis y reconocimiento de voz con un proveedor autorizado y coste visible. Aún no hay voz configurable."
                />
              </Tabs.Content>
              <Tabs.Content value="apariencia">
                <AppearancePanel c={config} patch={patch} />
              </Tabs.Content>
            </fieldset>
          </Tabs.Root>

          <Inspector
            agent={agent}
            blockers={blockers}
            dirty={dirty}
            canPublish={canPublish}
            onError={handleError}
          />
        </div>
      ) : (
        <Playground agent={agent} dirty={dirty} />
      )}

      {can('agents:write') && (
        <div className="flex flex-wrap gap-2 border-t border-line pt-6">
          <Button
            variant="quiet"
            size="sm"
            icon={<Copy className="size-4" aria-hidden />}
            onClick={() => setDupOpen(true)}
          >
            Duplicar
          </Button>
          {agent.status === 'active' ? (
            <Button
              variant="quiet"
              size="sm"
              icon={<Archive className="size-4" aria-hidden />}
              onClick={() => setArchived(true)}
            >
              Archivar
            </Button>
          ) : (
            <Button
              variant="quiet"
              size="sm"
              icon={<ArchiveRestore className="size-4" aria-hidden />}
              onClick={() => setArchived(false)}
            >
              Restaurar
            </Button>
          )}
        </div>
      )}

      <PublishDialog
        open={publishOpen}
        onOpenChange={setPublishOpen}
        busy={save.isPending || publish.isPending}
        willSave={dirty}
        nextVersion={(agent.published?.version ?? 0) + 1}
        onConfirm={doPublish}
      />
      <DuplicateDialog open={dupOpen} onOpenChange={setDupOpen} agent={agent} />
    </div>
  );
}

function Inspector({
  agent,
  blockers,
  dirty,
  canPublish,
  onError,
}: {
  agent: AgentDetail;
  blockers: string[];
  dirty: boolean;
  canPublish: boolean;
  onError: (e: unknown) => void;
}) {
  const qc = useQueryClient();
  const [promptOpen, setPromptOpen] = useState(false);
  const prompt = useSystemPrompt(agent.id, 'draft', promptOpen);
  const versions = useVersions(agent.id);
  const [activating, setActivating] = useState<string | null>(null);

  const activate = async (versionId: string) => {
    setActivating(versionId);
    try {
      const updated = await post<AgentDetail>(
        `/v1/agents/${agent.id}/versions/${versionId}/activate`,
      );
      qc.setQueryData(qk.agent(agent.id), updated);
      void qc.invalidateQueries({ queryKey: qk.versions(agent.id) });
      void qc.invalidateQueries({ queryKey: ['agents'] });
    } catch (err) {
      onError(err);
    } finally {
      setActivating(null);
    }
  };

  return (
    <aside className="flex flex-col gap-8" aria-label="Inspector">
      <Section title="Para publicar">
        {blockers.length === 0 ? (
          <p className="text-label text-success">La configuración está lista para publicarse.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {blockers.map((b) => (
              <li key={b} className="border-l-2 border-warning pl-3 text-label text-ink-muted">
                {b}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        title="Prompt de sistema"
        aside={
          <button
            className="text-label text-accent hover:underline"
            onClick={() => setPromptOpen((v) => !v)}
            aria-expanded={promptOpen}
          >
            {promptOpen ? 'Ocultar' : 'Vista previa'}
          </button>
        }
      >
        {promptOpen &&
          (prompt.isPending ? (
            <Skeleton className="h-48 w-full" />
          ) : prompt.error ? (
            <ErrorState error={prompt.error} onRetry={() => prompt.refetch()} />
          ) : (
            <div className="flex flex-col gap-2">
              {dirty && (
                <p className="text-meta text-warning">
                  Muestra el borrador guardado. Guarda para ver tus cambios.
                </p>
              )}
              <pre className="max-h-96 overflow-auto border border-line bg-well p-3 font-mono text-meta whitespace-pre-wrap text-ink-muted">
                {prompt.data}
              </pre>
            </div>
          ))}
        {!promptOpen && (
          <p className="text-meta text-ink-subtle">
            Exactamente lo que recibe el modelo antes del historial.
          </p>
        )}
      </Section>

      <Section title="Versiones">
        {versions.isPending ? (
          <LoadingRows rows={2} />
        ) : versions.error ? (
          <ErrorState error={versions.error} onRetry={() => versions.refetch()} />
        ) : versions.data.length === 0 ? (
          <p className="text-label text-ink-subtle">Sin versiones publicadas.</p>
        ) : (
          <ol className="divide-y divide-line border-y border-line">
            {versions.data.map((v) => (
              <li key={v.id} className="flex flex-col gap-1 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-label">
                    Versión {v.version}
                    {v.isActive && <span className="ml-2 text-accent">activa</span>}
                  </span>
                  {!v.isActive && canPublish && (
                    <Button
                      size="sm"
                      variant="quiet"
                      busy={activating === v.id}
                      icon={<RotateCcw className="size-3.5" aria-hidden />}
                      onClick={() => activate(v.id)}
                    >
                      Activar
                    </Button>
                  )}
                </div>
                <span className="text-meta text-ink-subtle">{formatDateTime(v.publishedAt)}</span>
                {v.note && <span className="text-meta text-ink-muted">{v.note}</span>}
                <span
                  className="font-mono text-meta text-ink-subtle"
                  title="SHA-256 de la configuración canónica"
                >
                  {v.configSha256.slice(0, 12)}
                </span>
              </li>
            ))}
          </ol>
        )}
      </Section>
    </aside>
  );
}

function Playground({ agent, dirty }: { agent: AgentDetail; dirty: boolean }) {
  const can = useCan();
  const qc = useQueryClient();
  const conversations = useConversations(agent.id);
  const simulated = usePublishedSimulated(agent.id);
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const active = selected ?? conversations.data?.[0]?.id ?? null;

  const create = async () => {
    setCreating(true);
    setError(null);
    try {
      const conv = await post<ConversationDTO>('/v1/conversations', { agentId: agent.id });
      await qc.invalidateQueries({ queryKey: ['conversations'] });
      setSelected(conv.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo crear la conversación.');
    } finally {
      setCreating(false);
    }
  };

  if (!agent.published) {
    return (
      <EmptyState
        title="Publica el agente para probarlo"
        body="Las conversaciones usan siempre una versión publicada e inmutable, nunca el borrador."
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {(dirty || agent.hasUnpublishedChanges) && (
        <Notice tone="warning">
          Estás probando la <strong>versión {agent.published.version}</strong> publicada. Los
          cambios del borrador no se aplican hasta publicar.
        </Notice>
      )}
      <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          {can('conversations:write') && agent.status === 'active' && (
            <Button
              onClick={create}
              busy={creating}
              icon={<MessageSquarePlus className="size-4" aria-hidden />}
            >
              Nueva conversación
            </Button>
          )}
          {error && (
            <p role="alert" className="text-label text-danger">
              {error}
            </p>
          )}
          {conversations.isPending ? (
            <LoadingRows rows={3} />
          ) : conversations.error ? (
            <ErrorState error={conversations.error} onRetry={() => conversations.refetch()} />
          ) : conversations.data.length === 0 ? (
            <p className="text-label text-ink-subtle">Sin conversaciones con este agente.</p>
          ) : (
            <ul className="flex flex-col border-y border-line">
              {conversations.data.map((c) => (
                <li key={c.id}>
                  <button
                    onClick={() => setSelected(c.id)}
                    aria-current={active === c.id || undefined}
                    className={cx(
                      'flex w-full flex-col gap-0.5 border-b border-line px-3 py-2.5 text-left last:border-b-0',
                      active === c.id ? 'bg-raised' : 'hover:bg-surface',
                    )}
                  >
                    <span className="truncate text-label">{c.title}</span>
                    <span className="text-meta text-ink-subtle">
                      {formatRelative(c.lastMessageAt ?? c.createdAt)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {active ? (
          <Chat
            conversationId={active}
            agentName={agent.name}
            simulated={simulated}
            canWrite={can('conversations:write') && agent.status === 'active'}
            className="h-[min(70dvh,720px)]"
          />
        ) : (
          <EmptyState
            title="Inicia una conversación"
            body="Crea una conversación para enviar el primer mensaje a la versión publicada."
          />
        )}
      </div>
    </div>
  );
}

function PublishDialog({
  open,
  onOpenChange,
  busy,
  willSave,
  nextVersion,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  busy: boolean;
  willSave: boolean;
  nextVersion: number;
  onConfirm: (note: string) => void;
}) {
  const [note, setNote] = useState('');
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Publicar versión ${nextVersion}`}
      description="Se crea una versión inmutable y pasa a ser la activa para conversaciones nuevas y existentes."
      footer={
        <>
          <Button variant="quiet" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button variant="primary" busy={busy} onClick={() => onConfirm(note)}>
            {willSave ? 'Guardar y publicar' : 'Publicar'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {willSave && <Notice>Hay cambios sin guardar: se guardarán antes de publicar.</Notice>}
        <Field
          label="Nota de la versión (opcional)"
          htmlFor="pub-note"
          hint="Qué cambió, para el historial."
        >
          <Textarea
            id="pub-note"
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
            className="min-h-20"
          />
        </Field>
      </div>
    </Dialog>
  );
}

function DuplicateDialog({
  open,
  onOpenChange,
  agent,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  agent: AgentDetail;
}) {
  const router = useRouter();
  const qc = useQueryClient();
  const [name, setName] = useState(`${agent.name} (copia)`);
  const [slug, setSlug] = useState(slugify(`${agent.slug}-copia`));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = SLUG_RE.test(slug) && name.trim().length > 0;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const created = await post<AgentDetail>(`/v1/agents/${agent.id}/duplicate`, {
        name: name.trim(),
        slug,
      });
      void qc.invalidateQueries({ queryKey: ['agents'] });
      onOpenChange(false);
      router.push(`/agents/${created.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo duplicar.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Duplicar agente"
      description="Copia el borrador guardado en un agente nuevo, sin versiones publicadas."
      footer={
        <>
          <Button variant="quiet" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button variant="primary" busy={busy} disabled={!valid} onClick={submit}>
            Duplicar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <Field label="Nombre" htmlFor="dup-name">
          <Input
            id="dup-name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field
          label="Identificador"
          htmlFor="dup-slug"
          error={
            slug && !SLUG_RE.test(slug)
              ? 'Usa entre 2 y 48 caracteres: minúsculas, números y guiones.'
              : null
          }
        >
          <Input
            id="dup-slug"
            className="font-mono"
            value={slug}
            maxLength={48}
            onChange={(e) => setSlug(e.target.value)}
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
