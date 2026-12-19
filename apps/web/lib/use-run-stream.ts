'use client';

import { useEffect, useRef, useState } from 'react';

export type StreamStatus =
  'idle' | 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'timed_out';

export interface RunStreamState {
  status: StreamStatus;
  text: string;
  usage: {
    inputTokens: number;
    outputTokens: number;
    source: 'provider' | 'estimated';
    latencyMs: number;
    costUsd: number | null;
    simulated: boolean;
    includedHistory: number;
  } | null;
  error: { code: string; message: string } | null;
  connection: 'open' | 'reconnecting' | 'closed';
}

const TERMINAL = new Set(['succeeded', 'failed', 'cancelled', 'timed_out']);
const INITIAL: RunStreamState = {
  status: 'idle',
  text: '',
  usage: null,
  error: null,
  connection: 'closed',
};

/** Reductor puro de eventos SSE → estado (sin efectos secundarios). */
export function applyRunEvent(
  prev: RunStreamState,
  ev: { type: string; data: Record<string, unknown> },
): RunStreamState {
  const next: RunStreamState = { ...prev, connection: 'open' };
  switch (ev.type) {
    case 'message.delta':
      next.text = prev.text + String(ev.data.text ?? '');
      break;
    case 'usage':
      next.usage = ev.data as unknown as RunStreamState['usage'];
      break;
    case 'run.status':
      next.status = String(ev.data.status) as StreamStatus;
      if (ev.data.errorCode) {
        next.error = {
          code: String(ev.data.errorCode),
          message: String(ev.data.errorMessage ?? ''),
        };
      }
      if (TERMINAL.has(next.status)) next.connection = 'closed';
      break;
  }
  return next;
}

/**
 * Sigue los eventos SSE de un run. EventSource reconecta enviando Last-Event-ID;
 * además se descartan eventos con seq ya vistos, así una reconexión nunca duplica
 * texto. Se cierra al llegar a un estado terminal.
 */
export function useRunStream(
  runId: string | null,
  onTerminal?: (s: RunStreamState) => void,
): RunStreamState {
  const [state, setState] = useState<RunStreamState>(INITIAL);
  const stateRef = useRef<RunStreamState>(INITIAL);
  const lastSeq = useRef(0);
  const terminalCb = useRef(onTerminal);
  useEffect(() => {
    terminalCb.current = onTerminal;
  });

  useEffect(() => {
    const commit = (s: RunStreamState) => {
      stateRef.current = s;
      setState(s);
    };
    if (!runId) {
      commit(INITIAL);
      return;
    }
    lastSeq.current = 0;
    commit({ ...INITIAL, status: 'queued', connection: 'open' });
    const es = new EventSource(`/api/v1/runs/${runId}/events`);

    const handle = (e: MessageEvent<string>) => {
      let ev: { seq: number; type: string; data: Record<string, unknown> };
      try {
        ev = JSON.parse(e.data);
      } catch {
        return;
      }
      if (ev.seq <= lastSeq.current) return;
      lastSeq.current = ev.seq;
      const next = applyRunEvent(stateRef.current, ev);
      commit(next);
      if (next.connection === 'closed') {
        es.close();
        terminalCb.current?.(next);
      }
    };

    for (const t of ['run.status', 'message.delta', 'message.completed', 'usage']) {
      es.addEventListener(t, handle as EventListener);
    }
    es.onerror = () => {
      if (!TERMINAL.has(stateRef.current.status))
        commit({ ...stateRef.current, connection: 'reconnecting' });
    };
    return () => es.close();
  }, [runId]);

  return state;
}
