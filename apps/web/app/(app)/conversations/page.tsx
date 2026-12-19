'use client';

import { Archive, MessageSquarePlus } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import type { ConversationDTO } from '@lisa/contracts';
import { Chat } from '@/components/chat';
import { useCan } from '@/components/shell';
import {
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  LoadingRows,
  PageHeader,
  Select,
  cx,
} from '@/components/ui';
import { ApiError, post } from '@/lib/api';
import { formatRelative } from '@/lib/format';
import { useAgents, useConversations, useInvalidate, usePublishedSimulated } from '@/lib/queries';

export default function ConversationsPage() {
  return (
    <Suspense fallback={<LoadingRows rows={4} />}>
      <Conversations />
    </Suspense>
  );
}

function Conversations() {
  const can = useCan();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const conversations = useConversations();
  const invalidate = useInvalidate();
  const [newOpen, setNewOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // La conversación activa vive en la URL: recargar la página conserva la vista.
  const selectedId = params.get('c');
  const select = (id: string | null) =>
    router.replace(id ? `${pathname}?c=${id}` : pathname, { scroll: false });
  const active =
    conversations.data?.find((c) => c.id === selectedId) ?? conversations.data?.[0] ?? null;
  const simulated = usePublishedSimulated(active?.agentId);

  const archive = async (c: ConversationDTO) => {
    setError(null);
    try {
      await post(`/v1/conversations/${c.id}/archive`);
      await invalidate(['conversations']);
      if (active?.id === c.id) select(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo archivar.');
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Conversaciones"
        description="Tus conversaciones con agentes publicados. Cada una es privada para quien la inició."
        actions={
          can('conversations:write') && (
            <Button
              variant="primary"
              icon={<MessageSquarePlus className="size-4" aria-hidden />}
              onClick={() => setNewOpen(true)}
            >
              Nueva conversación
            </Button>
          )
        }
      />
      {error && (
        <p role="alert" className="text-label text-danger">
          {error}
        </p>
      )}

      {conversations.isPending ? (
        <LoadingRows rows={4} label="Cargando conversaciones" />
      ) : conversations.error ? (
        <ErrorState error={conversations.error} onRetry={() => conversations.refetch()} />
      ) : conversations.data.length === 0 ? (
        <EmptyState
          title="Sin conversaciones"
          body="Inicia una con cualquier agente publicado. También puedes probar agentes desde Agent Studio."
          action={
            <Link href="/agents" className="text-label text-accent hover:underline">
              Ir a Agent Studio
            </Link>
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
          <ul
            className="flex max-h-[70dvh] flex-col overflow-y-auto border-y border-line"
            aria-label="Conversaciones"
          >
            {conversations.data.map((c) => (
              <li
                key={c.id}
                className="group flex items-stretch border-b border-line last:border-b-0"
              >
                <button
                  onClick={() => select(c.id)}
                  aria-current={active?.id === c.id || undefined}
                  className={cx(
                    'flex min-w-0 flex-1 flex-col gap-0.5 px-3 py-3 text-left',
                    active?.id === c.id ? 'bg-raised' : 'hover:bg-surface',
                  )}
                >
                  <span className="truncate text-label">{c.title}</span>
                  <span className="flex justify-between gap-2 text-meta text-ink-subtle">
                    <span className="truncate">{c.agentName}</span>
                    <span className="shrink-0">
                      {formatRelative(c.lastMessageAt ?? c.createdAt)}
                    </span>
                  </span>
                </button>
                {can('conversations:write') && (
                  <button
                    onClick={() => archive(c)}
                    aria-label={`Archivar ${c.title}`}
                    title="Archivar"
                    className={cx(
                      'px-3 text-ink-subtle hover:text-ink',
                      active?.id === c.id ? 'bg-raised' : 'hover:bg-surface',
                    )}
                  >
                    <Archive className="size-4" aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {active && (
            <Chat
              key={active.id}
              conversationId={active.id}
              agentName={active.agentName}
              simulated={simulated}
              canWrite={can('conversations:write')}
              className="h-[min(72dvh,760px)]"
            />
          )}
        </div>
      )}

      <NewConversationDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        onCreated={async (c) => {
          await invalidate(['conversations']);
          select(c.id);
        }}
      />
    </div>
  );
}

function NewConversationDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreated: (c: ConversationDTO) => void;
}) {
  const agents = useAgents();
  const published = (agents.data ?? []).filter((a) => a.published && a.status === 'active');
  const [agentId, setAgentId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = agentId || published[0]?.id || '';

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const c = await post<ConversationDTO>('/v1/conversations', { agentId: chosen });
      onOpenChange(false);
      onCreated(c);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo crear la conversación.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Nueva conversación"
      footer={
        <>
          <Button variant="quiet" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button variant="primary" busy={busy} disabled={!chosen} onClick={submit}>
            Iniciar
          </Button>
        </>
      }
    >
      {agents.isPending ? (
        <LoadingRows rows={1} />
      ) : published.length === 0 ? (
        <p className="text-ink-muted">
          No hay agentes publicados.{' '}
          <Link href="/agents" className="text-accent underline">
            Publica uno en Agent Studio
          </Link>
          .
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          <Field label="Agente" htmlFor="conv-agent" hint="Se usará su versión publicada activa.">
            <Select id="conv-agent" value={chosen} onChange={(e) => setAgentId(e.target.value)}>
              {published.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} (v{a.published!.version})
                </option>
              ))}
            </Select>
          </Field>
          {error && (
            <p role="alert" className="text-label text-danger">
              {error}
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}
