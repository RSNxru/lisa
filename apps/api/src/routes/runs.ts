import { z } from 'zod';
import { busNames } from '@lisa/config';
import { ErrorResponse, RunDTO } from '@lisa/contracts';
import { runsRepo, usageRepo } from '@lisa/db';
import { RUN_STATUSES, can, isTerminal } from '@lisa/domain';
import type { RunStatus } from '@lisa/domain';
import type { App, AppDeps } from '../context';
import { toRunDTO } from '../dto';
import { notFound } from '../lib/errors';
import type { WorkspaceContext } from '../plugins/auth';
import { authorize, needs } from '../plugins/auth';

const IdParams = z.object({ id: z.string().uuid() });
const HEARTBEAT_MS = 15_000;

interface WireEvent {
  seq: number;
  type: string;
  data: Record<string, unknown>;
  createdAt: string;
}

export async function runRoutes(app: App, deps: AppDeps) {
  const { db } = deps;
  const names = busNames(deps.env.LISA_REDIS_PREFIX);

  /** Un run es visible para su creador; los admin ven todos los del workspace. */
  async function loadVisibleRun(ctx: WorkspaceContext, runId: string) {
    const run = await runsRepo.getRun(db, ctx.workspace.id, runId);
    if (!run) throw notFound('Ejecución');
    if (run.createdBy !== ctx.user.id && !can(ctx.role, 'audit:read')) throw notFound('Ejecución');
    return run;
  }

  app.get(
    '/v1/runs',
    {
      preHandler: needs('runs:read'),
      schema: {
        tags: ['runs'],
        querystring: z.object({
          status: z.enum(RUN_STATUSES).optional(),
          agentId: z.string().uuid().optional(),
          before: z.string().datetime({ offset: true }).optional(),
          limit: z.coerce.number().int().min(1).max(100).default(30),
        }),
        response: { 200: z.object({ items: z.array(RunDTO) }) },
      },
    },
    async (req) => {
      const ctx = authorize(req, 'runs:read');
      const rows = await runsRepo.listRuns(db, {
        workspaceId: ctx.workspace.id,
        ...(can(ctx.role, 'audit:read') ? {} : { createdBy: ctx.user.id }),
        ...(req.query.status ? { status: req.query.status as RunStatus } : {}),
        ...(req.query.agentId ? { agentId: req.query.agentId } : {}),
        ...(req.query.before ? { before: new Date(req.query.before) } : {}),
        limit: req.query.limit,
      });
      return {
        items: rows.map((r) =>
          toRunDTO(r.run, {
            agentName: r.agentName,
            usage: {
              inputTokens: r.inputTokens,
              outputTokens: r.outputTokens,
              tokenSource: r.tokenSource,
              latencyMs: r.latencyMs,
              costUsd: r.costUsd,
            },
          }),
        ),
      };
    },
  );

  app.get(
    '/v1/runs/:id',
    {
      preHandler: needs('runs:read'),
      schema: { tags: ['runs'], params: IdParams, response: { 200: RunDTO, 404: ErrorResponse } },
    },
    async (req) => {
      const ctx = authorize(req, 'runs:read');
      const run = await loadVisibleRun(ctx, req.params.id);
      const extra = await runsRepo.getRunUsage(db, ctx.workspace.id, run.id);
      const u = extra?.usage ?? null;
      return toRunDTO(run, {
        ...(extra ? { agentName: extra.agentName } : {}),
        usage: u
          ? {
              inputTokens: u.inputTokens,
              outputTokens: u.outputTokens,
              tokenSource: u.tokenSource,
              latencyMs: u.latencyMs,
              costUsd: u.costUsd,
            }
          : null,
      });
    },
  );

  app.post(
    '/v1/runs/:id/cancel',
    {
      preHandler: needs('runs:cancel'),
      schema: { tags: ['runs'], params: IdParams, response: { 200: RunDTO, 404: ErrorResponse } },
    },
    async (req) => {
      const ctx = authorize(req, 'runs:cancel');
      const run = await loadVisibleRun(ctx, req.params.id);
      const outcome = await runsRepo.requestCancel(db, ctx.workspace.id, run.id);
      if (outcome.outcome === 'cancelled') {
        // Run en cola: lo cerramos aquí mismo (el worker no lo reclamará).
        const ev = await runsRepo.appendRunEvent(db, {
          workspaceId: ctx.workspace.id,
          runId: run.id,
          type: 'run.status',
          data: { status: 'cancelled' },
        });
        await deps.redis.publish(names.runChannel(run.id), JSON.stringify(toWire(ev)));
      } else if (outcome.outcome === 'requested') {
        await deps.redis.publish(names.cancelChannel, run.id);
      }
      await usageRepo.insertAudit(db, {
        workspaceId: ctx.workspace.id,
        actorUserId: ctx.user.id,
        action: 'run.cancel',
        targetType: 'run',
        targetId: run.id,
        metadata: { outcome: outcome.outcome },
        ip: req.ip,
        requestId: req.id,
      });
      const fresh = (await runsRepo.getRun(db, ctx.workspace.id, run.id))!;
      return toRunDTO(fresh);
    },
  );

  /**
   * Stream SSE de eventos. Replay desde Postgres (seq > Last-Event-ID) + eventos en
   * vivo vía Redis. Cierra al llegar a un estado terminal. Autorización idéntica a
   * GET /v1/runs/:id (se valida ANTES de abrir el stream).
   */
  app.get(
    '/v1/runs/:id/events',
    {
      preHandler: needs('runs:read'),
      schema: {
        tags: ['runs'],
        description: 'text/event-stream. Reanudable con la cabecera Last-Event-ID o ?after=<seq>.',
        params: IdParams,
        querystring: z.object({ after: z.coerce.number().int().min(0).optional() }),
      },
      config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const ctx = authorize(req, 'runs:read');
      const run = await loadVisibleRun(ctx, req.params.id);
      const headerId = Number.parseInt(String(req.headers['last-event-id'] ?? ''), 10);
      let lastSeq = Number.isFinite(headerId) ? headerId : (req.query.after ?? 0);

      reply.hijack();
      const raw = reply.raw;
      raw.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
        'x-request-id': req.id,
      });
      raw.write('retry: 2000\n\n');

      let closed = false;
      let replaying = true;
      const buffered: WireEvent[] = [];
      let unsubscribe: (() => Promise<void>) | null = null;

      const finish = async () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        if (unsubscribe) await unsubscribe();
        raw.end();
      };

      const write = (ev: WireEvent) => {
        if (closed || ev.seq <= lastSeq) return false;
        raw.write(`id: ${ev.seq}\nevent: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`);
        lastSeq = ev.seq;
        return ev.type === 'run.status' && isTerminal(String(ev.data.status) as RunStatus);
      };

      /** Recupera de la DB cualquier hueco (seq > lastSeq) y lo emite. */
      const catchUp = async (): Promise<boolean> => {
        const rows = await runsRepo.listEventsAfter(db, ctx.workspace.id, run.id, lastSeq);
        let terminal = false;
        for (const r of rows) terminal = write(toWire(r)) || terminal;
        return terminal;
      };

      const heartbeat = setInterval(() => {
        if (!closed) raw.write(': ping\n\n');
      }, HEARTBEAT_MS);
      req.raw.on('close', () => void finish());

      try {
        unsubscribe = await deps.hub.subscribe(names.runChannel(run.id), (payload) => {
          let ev: WireEvent;
          try {
            ev = JSON.parse(payload) as WireEvent;
          } catch {
            return;
          }
          if (replaying) {
            buffered.push(ev);
            return;
          }
          void (async () => {
            // Hueco detectado (p. ej. publicación perdida): se rellena desde la DB.
            const terminal = ev.seq > lastSeq + 1 ? await catchUp() : write(ev);
            if (terminal) await finish();
          })().catch(() => void finish());
        });

        let terminal = await catchUp();
        replaying = false;
        for (const ev of buffered.sort((a, b) => a.seq - b.seq)) terminal = write(ev) || terminal;
        if (!terminal) {
          // El run pudo terminar sin evento terminal visible (p. ej. reaper): verificar estado.
          const fresh = await runsRepo.getRun(db, ctx.workspace.id, run.id);
          if (fresh && isTerminal(fresh.status)) terminal = (await catchUp()) || true;
        }
        if (terminal) await finish();
      } catch (err) {
        req.log.error({ err }, 'sse stream error');
        await finish();
      }
    },
  );
}

function toWire(r: runsRepo.RunEventRow): WireEvent {
  return {
    seq: r.seq,
    type: r.type,
    data: r.data,
    createdAt: (r.createdAt instanceof Date ? r.createdAt : new Date(r.createdAt)).toISOString(),
  };
}

export { toWire };
