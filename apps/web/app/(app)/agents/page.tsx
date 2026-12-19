'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { FormEvent } from 'react';
import { useState } from 'react';
import type { AgentDetail } from '@lisa/contracts';
import { SLUG_RE } from '@lisa/domain';
import { useCan } from '@/components/shell';
import {
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingRows,
  PageHeader,
  Select,
  Tag,
  cx,
} from '@/components/ui';
import { ApiError, post } from '@/lib/api';
import { formatRelative } from '@/lib/format';
import { slugify } from '@/lib/slug';
import { useAgents, useInvalidate, useTemplates } from '@/lib/queries';

export default function AgentsPage() {
  const can = useCan();
  const [showArchived, setShowArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const agents = useAgents(showArchived);

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Agent Studio"
        description="Cada agente es una configuración versionada: edita el borrador, publícalo y conversa con la versión activa."
        actions={
          can('agents:write') && (
            <Button
              variant="primary"
              icon={<Plus className="size-4" aria-hidden />}
              onClick={() => setCreating(true)}
            >
              Nuevo agente
            </Button>
          )
        }
      />

      <label className="flex items-center gap-2 self-start text-label text-ink-muted">
        <input
          type="checkbox"
          checked={showArchived}
          onChange={(e) => setShowArchived(e.target.checked)}
          className="size-4 accent-[var(--color-brand-hover)]"
        />
        Mostrar archivados
      </label>

      {agents.isPending ? (
        <LoadingRows rows={4} label="Cargando agentes" />
      ) : agents.error ? (
        <ErrorState error={agents.error} onRetry={() => agents.refetch()} />
      ) : agents.data.length === 0 ? (
        <EmptyState
          title="No hay agentes todavía"
          body="Crea el primero desde una plantilla (ABI, LIA, ISA, SOI, NIS) o en blanco. Las plantillas solo prellenan identidad y personalidad: no activan herramientas ni conocimiento."
          action={
            can('agents:write') && (
              <Button variant="primary" onClick={() => setCreating(true)}>
                Crear agente
              </Button>
            )
          }
        />
      ) : (
        <ul className="grid gap-px border border-line bg-line md:grid-cols-2 xl:grid-cols-3">
          {agents.data.map((a) => (
            <li key={a.id} className="bg-canvas">
              <Link
                href={`/agents/${a.id}`}
                className="group flex h-full flex-col gap-4 p-5 transition-colors hover:bg-surface"
              >
                <div className="flex items-start gap-4">
                  <span
                    aria-hidden
                    className={cx(
                      'flex size-11 shrink-0 items-center justify-center border text-label font-medium tracking-wide',
                      a.status === 'archived'
                        ? 'border-line text-ink-subtle'
                        : 'border-brand/70 bg-accent-soft text-accent',
                    )}
                  >
                    {a.initials}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-[1.0625rem] group-hover:text-accent">
                      {a.name}
                    </span>
                    <span className="truncate font-mono text-meta text-ink-subtle">{a.slug}</span>
                  </div>
                </div>
                <p className="line-clamp-2 min-h-10 text-label text-ink-muted">
                  {a.description || 'Sin descripción.'}
                </p>
                <div className="mt-auto flex flex-wrap items-center gap-2">
                  {a.status === 'archived' ? (
                    <Tag>Archivado</Tag>
                  ) : a.published ? (
                    <Tag tone="brand">Publicado v{a.published.version}</Tag>
                  ) : (
                    <Tag>Borrador</Tag>
                  )}
                  {a.hasUnpublishedChanges && a.published && (
                    <Tag tone="warning">Cambios sin publicar</Tag>
                  )}
                  <span className="ml-auto text-meta text-ink-subtle">
                    Editado {formatRelative(a.updatedAt)}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <CreateAgentDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}

function CreateAgentDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const router = useRouter();
  const invalidate = useInvalidate();
  const templates = useTemplates();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [templateKey, setTemplateKey] = useState('blank');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectiveSlug = slugTouched ? slug : slugify(name);
  const slugValid = SLUG_RE.test(effectiveSlug);
  const template = templates.data?.find((t) => t.key === templateKey);

  const reset = () => {
    setName('');
    setSlug('');
    setSlugTouched(false);
    setTemplateKey('blank');
    setError(null);
    setBusy(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !slugValid) return;
    setBusy(true);
    setError(null);
    try {
      const agent = await post<AgentDetail>('/v1/agents', {
        name: name.trim(),
        slug: effectiveSlug,
        ...(templateKey !== 'blank' ? { templateKey } : {}),
      });
      await invalidate(['agents']);
      onOpenChange(false);
      reset();
      router.push(`/agents/${agent.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo crear el agente.');
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) reset();
      }}
      title="Nuevo agente"
      description="Se crea como borrador. Podrás ajustar todo antes de publicarlo."
    >
      <form id="create-agent" onSubmit={submit} className="flex flex-col gap-5">
        <Field label="Plantilla" htmlFor="tpl" hint={template?.summary}>
          <Select id="tpl" value={templateKey} onChange={(e) => setTemplateKey(e.target.value)}>
            <option value="blank">En blanco</option>
            {templates.data
              ?.filter((t) => t.key !== 'blank')
              .map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Nombre" htmlFor="agent-name">
          <Input
            id="agent-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            required
            autoFocus
          />
        </Field>
        <Field
          label="Identificador"
          htmlFor="agent-slug"
          hint="Minúsculas, números y guiones. Único en el workspace; no se puede cambiar después."
          error={
            effectiveSlug && !slugValid
              ? 'Usa entre 2 y 48 caracteres: minúsculas, números y guiones.'
              : null
          }
        >
          <Input
            id="agent-slug"
            className="font-mono"
            value={effectiveSlug}
            onChange={(e) => {
              setSlugTouched(true);
              setSlug(e.target.value);
            }}
            maxLength={48}
            aria-invalid={(effectiveSlug && !slugValid) || undefined}
          />
        </Field>
        {error && (
          <p role="alert" className="text-label text-danger">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <Button variant="quiet" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" busy={busy} disabled={!name.trim() || !slugValid}>
            Crear agente
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
