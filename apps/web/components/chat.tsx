'use client';

import { ArrowUp, Square } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { MessageDTO } from '@lisa/contracts';
import { ApiError, post } from '@/lib/api';
import { ERROR_LABEL, formatCost, formatMs, formatNumber, formatDateTime } from '@/lib/format';
import { qk, useMessages } from '@/lib/queries';
import type { RunStreamState } from '@/lib/use-run-stream';
import { useRunStream } from '@/lib/use-run-stream';
import { Button, ErrorState, LoadingRows, RunStatusTag, SimulatedTag, Tag, cx } from './ui';

type PostMessageResult = { message: MessageDTO; runId: string; created: boolean };

const ACTIVE = new Set(['queued', 'running']);

/**
 * Conversación con un agente publicado. El historial viene de la API (fuente de
 * verdad: Postgres); la respuesta en curso llega por SSE y, al terminar, se
 * recarga el historial persistido. Si la página se recarga a mitad de una
 * ejecución, se retoma el stream del run pendiente.
 */
export function Chat({
  conversationId,
  agentName,
  simulated,
  canWrite,
  className,
}: {
  conversationId: string;
  agentName: string;
  simulated: boolean;
  canWrite: boolean;
  className?: string;
}) {
  const qc = useQueryClient();
  const messages = useMessages(conversationId);
  const [runId, setRunId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [announce, setAnnounce] = useState('');
  const pendingClientId = useRef<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const resumedFor = useRef<string | null>(null);

  const items = useMemo(() => messages.data?.items ?? [], [messages.data]);

  // Retomar un run sin respuesta persistida (recarga a mitad de ejecución).
  useEffect(() => {
    if (runId || resumedFor.current === conversationId || !messages.data) return;
    resumedFor.current = conversationId;
    const last = items.at(-1);
    if (last?.role === 'user' && last.runId) setRunId(last.runId);
  }, [conversationId, items, messages.data, runId]);

  useEffect(() => {
    setRunId(null);
    resumedFor.current = null;
  }, [conversationId]);

  const onTerminal = async (s: RunStreamState) => {
    setAnnounce(
      s.status === 'succeeded' ? 'Respuesta completada.' : `Ejecución finalizada: ${s.status}.`,
    );
    await qc.invalidateQueries({ queryKey: qk.messages(conversationId) });
    void qc.invalidateQueries({ queryKey: ['runs'] });
    void qc.invalidateQueries({ queryKey: ['usage'] });
    void qc.invalidateQueries({ queryKey: ['conversations'] });
  };
  const stream = useRunStream(runId, onTerminal);

  // Una vez que el historial contiene la respuesta del run, se deja de mostrar el stream.
  const persistedForRun = runId
    ? items.some((m) => m.role === 'assistant' && m.runId === runId)
    : false;
  const streaming = runId && !persistedForRun;
  const busy = sending || (streaming && ACTIVE.has(stream.status));

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [items.length, stream.text, stream.status]);

  const send = async () => {
    const content = draft.trim();
    if (!content || busy) return;
    setSending(true);
    setSendError(null);
    // Mismo id en reintentos tras un fallo de red: la API no duplica el mensaje.
    pendingClientId.current ??= crypto.randomUUID();
    try {
      const res = await post<PostMessageResult>(`/v1/conversations/${conversationId}/messages`, {
        content,
        clientMessageId: pendingClientId.current,
      });
      pendingClientId.current = null;
      setDraft('');
      await qc.invalidateQueries({ queryKey: qk.messages(conversationId) });
      setRunId(res.runId);
    } catch (err) {
      if (err instanceof ApiError && err.status !== 0) pendingClientId.current = null;
      setSendError(
        err instanceof ApiError
          ? err.code === 'budget_exceeded'
            ? 'Se alcanzó el límite diario del workspace. Un administrador puede revisarlo en Control Center.'
            : err.message
          : 'No se pudo enviar el mensaje.',
      );
    } finally {
      setSending(false);
    }
  };

  const cancel = async () => {
    if (!runId) return;
    try {
      await post(`/v1/runs/${runId}/cancel`);
    } catch (err) {
      setSendError(err instanceof ApiError ? err.message : 'No se pudo cancelar.');
    }
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <div className={cx('flex min-h-0 flex-col border border-line bg-surface', className)}>
      <div className="relative flex h-12 items-center justify-between gap-3 border-b border-line px-4">
        <span className="truncate text-label text-ink-muted">
          Conversación con <span className="text-ink">{agentName}</span>
        </span>
        <div className="flex items-center gap-2">
          {simulated && <SimulatedTag />}
          {streaming && <RunStatusTag status={stream.status} />}
        </div>
        {/* Filamento: solo visible mientras el stream real está en cola o ejecutando. */}
        {streaming && ACTIVE.has(stream.status) && (
          <span aria-hidden className="absolute inset-x-0 -bottom-px h-px overflow-hidden">
            <span className="lisa-filament block h-full w-full bg-accent" />
          </span>
        )}
      </div>

      <div
        ref={scroller}
        className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-5"
        aria-label="Mensajes"
      >
        {messages.isPending ? (
          <LoadingRows rows={3} label="Cargando historial" />
        ) : messages.error ? (
          <ErrorState error={messages.error} onRetry={() => messages.refetch()} />
        ) : items.length === 0 && !streaming ? (
          <p className="m-auto max-w-sm text-center text-label text-ink-subtle">
            Escribe el primer mensaje. El historial queda guardado y puedes retomarlo al recargar.
          </p>
        ) : (
          items.map((m) => <Bubble key={m.id} m={m} />)
        )}
        {streaming && (
          <div className="flex flex-col gap-2">
            <div className="max-w-[min(72ch,100%)] border-l border-brand pl-4">
              {stream.text ? (
                <p className="whitespace-pre-wrap break-words">{stream.text}</p>
              ) : ACTIVE.has(stream.status) ? (
                <p className="text-label text-ink-subtle">
                  {stream.status === 'queued' ? 'En cola…' : 'Generando…'}
                </p>
              ) : null}
            </div>
            <StreamMeta s={stream} />
          </div>
        )}
      </div>

      <div aria-live="polite" className="sr-only">
        {announce}
      </div>

      {canWrite ? (
        <div className="border-t border-line p-3">
          {sendError && (
            <p role="alert" className="mb-2 text-label text-danger">
              {sendError}
            </p>
          )}
          <div className="flex items-end gap-2">
            <label htmlFor={`composer-${conversationId}`} className="sr-only">
              Mensaje para {agentName}
            </label>
            <textarea
              id={`composer-${conversationId}`}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKey}
              rows={2}
              maxLength={32000}
              placeholder="Escribe un mensaje. Enter envía; Mayús+Enter agrega una línea."
              className="max-h-48 min-h-12 flex-1 resize-y border border-line-input bg-well px-3 py-2 text-[0.875rem] leading-6 focus:border-accent focus:outline-none"
            />
            {busy && runId ? (
              <Button
                variant="secondary"
                onClick={cancel}
                icon={<Square className="size-3.5" aria-hidden />}
                className="h-12"
              >
                Detener
              </Button>
            ) : (
              <Button
                variant="primary"
                onClick={send}
                busy={sending}
                disabled={!draft.trim()}
                icon={!sending && <ArrowUp className="size-4" aria-hidden />}
                className="h-12"
              >
                Enviar
              </Button>
            )}
          </div>
        </div>
      ) : (
        <p className="border-t border-line px-4 py-3 text-label text-ink-subtle">
          Tu rol permite leer, no enviar mensajes.
        </p>
      )}
    </div>
  );
}

function Bubble({ m }: { m: MessageDTO }) {
  if (m.role === 'user') {
    return (
      <div className="flex flex-col items-end gap-1">
        <p className="max-w-[min(64ch,90%)] whitespace-pre-wrap break-words bg-raised px-4 py-2.5">
          {m.content}
        </p>
        <span className="text-meta text-ink-subtle">{formatDateTime(m.createdAt)}</span>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="max-w-[min(72ch,100%)] border-l border-line-strong pl-4">
        {m.content ? (
          <p className="whitespace-pre-wrap break-words">{m.content}</p>
        ) : (
          <p className="text-label text-ink-subtle">Sin contenido.</p>
        )}
      </div>
      <div className="flex items-center gap-2 pl-4">
        <span className="text-meta text-ink-subtle">{formatDateTime(m.createdAt)}</span>
        {m.status === 'partial' && <Tag tone="warning">Respuesta parcial</Tag>}
        {m.status === 'error' && <Tag tone="warning">Con error</Tag>}
      </div>
    </div>
  );
}

function StreamMeta({ s }: { s: RunStreamState }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-4 text-meta text-ink-subtle">
      {s.error && (
        <span className="text-danger">{ERROR_LABEL[s.error.code] ?? s.error.message}</span>
      )}
      {s.usage && (
        <>
          <span
            title={
              s.usage.source === 'estimated'
                ? 'Estimado: el proveedor no informó tokens'
                : 'Informado por el proveedor'
            }
          >
            {formatNumber(s.usage.inputTokens)} entrada, {formatNumber(s.usage.outputTokens)} salida
            {s.usage.source === 'estimated' && ' (estimado)'}
          </span>
          <span>{formatMs(s.usage.latencyMs)}</span>
          <span>{formatCost(s.usage.costUsd)}</span>
        </>
      )}
      {s.connection === 'reconnecting' && <span className="text-warning">Reconectando…</span>}
    </div>
  );
}
