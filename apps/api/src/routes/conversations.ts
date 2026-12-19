import { z } from 'zod';
import {
  ConversationDTO,
  CreateConversationBody,
  ErrorResponse,
  MessagePage,
  PostMessageBody,
  PostMessageResponse,
} from '@lisa/contracts';
import { agentsRepo, conversationsRepo, providersRepo, runsRepo, usageRepo } from '@lisa/db';
import type { App, AppDeps } from '../context';
import { toConversationDTO, toMessageDTO } from '../dto';
import { ApiError, conflict, notFound } from '../lib/errors';
import { authorize, needs } from '../plugins/auth';

const IdParams = z.object({ id: z.string().uuid() });

function startOfUtcDay(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export async function conversationRoutes(app: App, deps: AppDeps) {
  const { db, env } = deps;

  app.get(
    '/v1/conversations',
    {
      preHandler: needs('conversations:read'),
      schema: {
        tags: ['conversations'],
        querystring: z.object({
          agentId: z.string().uuid().optional(),
          limit: z.coerce.number().int().min(1).max(100).default(30),
        }),
        response: { 200: z.object({ items: z.array(ConversationDTO) }) },
      },
    },
    async (req) => {
      const ctx = authorize(req, 'conversations:read');
      const rows = await conversationsRepo.listConversations(db, {
        workspaceId: ctx.workspace.id,
        userId: ctx.user.id,
        ...(req.query.agentId ? { agentId: req.query.agentId } : {}),
        limit: req.query.limit,
      });
      return { items: rows.map((r) => toConversationDTO(r.conversation, r.agentName)) };
    },
  );

  app.post(
    '/v1/conversations',
    {
      preHandler: needs('conversations:write'),
      schema: {
        tags: ['conversations'],
        body: CreateConversationBody,
        response: { 201: ConversationDTO, 404: ErrorResponse, 409: ErrorResponse },
      },
    },
    async (req, reply) => {
      const ctx = authorize(req, 'conversations:write');
      const agent = await agentsRepo.getAgent(db, ctx.workspace.id, req.body.agentId);
      if (!agent) throw notFound('Agente');
      if (agent.status !== 'active') throw conflict('El agente está archivado.');
      if (!agent.publishedVersionId) {
        throw new ApiError(
          409,
          'agent_not_published',
          'Publica el agente antes de conversar con él.',
        );
      }
      const conv = await conversationsRepo.createConversation(db, {
        workspaceId: ctx.workspace.id,
        agentId: agent.id,
        userId: ctx.user.id,
        title: req.body.title ?? `Conversación con ${agent.name}`,
      });
      return reply.code(201).send(toConversationDTO(conv, agent.name));
    },
  );

  app.get(
    '/v1/conversations/:id',
    {
      preHandler: needs('conversations:read'),
      schema: {
        tags: ['conversations'],
        params: IdParams,
        response: { 200: ConversationDTO, 404: ErrorResponse },
      },
    },
    async (req) => {
      const ctx = authorize(req, 'conversations:read');
      const conv = await conversationsRepo.getConversation(
        db,
        ctx.workspace.id,
        ctx.user.id,
        req.params.id,
      );
      if (!conv) throw notFound('Conversación');
      const agent = await agentsRepo.getAgent(db, ctx.workspace.id, conv.agentId);
      return toConversationDTO(conv, agent?.name ?? '');
    },
  );

  app.post(
    '/v1/conversations/:id/archive',
    {
      preHandler: needs('conversations:write'),
      schema: {
        tags: ['conversations'],
        params: IdParams,
        response: { 204: z.null(), 404: ErrorResponse },
      },
    },
    async (req, reply) => {
      const ctx = authorize(req, 'conversations:write');
      const ok = await conversationsRepo.archiveConversation(
        db,
        ctx.workspace.id,
        ctx.user.id,
        req.params.id,
      );
      if (!ok) throw notFound('Conversación');
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/v1/conversations/:id/messages',
    {
      preHandler: needs('conversations:read'),
      schema: {
        tags: ['conversations'],
        params: IdParams,
        querystring: z.object({
          beforeSeq: z.coerce.number().int().min(1).optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
        }),
        response: { 200: MessagePage, 404: ErrorResponse },
      },
    },
    async (req) => {
      const ctx = authorize(req, 'conversations:read');
      const conv = await conversationsRepo.getConversation(
        db,
        ctx.workspace.id,
        ctx.user.id,
        req.params.id,
      );
      if (!conv) throw notFound('Conversación');
      const page = await conversationsRepo.listMessages(db, {
        workspaceId: ctx.workspace.id,
        conversationId: conv.id,
        ...(req.query.beforeSeq !== undefined ? { beforeSeq: req.query.beforeSeq } : {}),
        limit: req.query.limit,
      });
      return { items: page.items.map(toMessageDTO), nextBeforeSeq: page.nextBeforeSeq };
    },
  );

  app.post(
    '/v1/conversations/:id/messages',
    {
      preHandler: needs('conversations:write'),
      schema: {
        tags: ['conversations'],
        description:
          'Registra el mensaje y crea una ejecución (202). La respuesta se transmite por GET /v1/runs/:id/events.',
        params: IdParams,
        body: PostMessageBody,
        response: {
          202: PostMessageResponse,
          200: PostMessageResponse,
          404: ErrorResponse,
          409: ErrorResponse,
          429: ErrorResponse,
        },
      },
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const ctx = authorize(req, 'conversations:write');
      const conv = await conversationsRepo.getConversation(
        db,
        ctx.workspace.id,
        ctx.user.id,
        req.params.id,
      );
      if (!conv || conv.status !== 'active') throw notFound('Conversación');
      const agent = await agentsRepo.getAgent(db, ctx.workspace.id, conv.agentId);
      if (!agent || agent.status !== 'active') throw conflict('El agente no está disponible.');
      if (!agent.publishedVersionId) {
        throw new ApiError(409, 'agent_not_published', 'El agente no tiene una versión publicada.');
      }
      const version = await agentsRepo.getVersion(db, ctx.workspace.id, agent.publishedVersionId);
      if (!version)
        throw new ApiError(409, 'agent_not_published', 'Versión publicada no encontrada.');

      const providerId = version.config.model.providerId;
      const provider = providerId
        ? await providersRepo.getProvider(db, ctx.workspace.id, providerId)
        : null;
      if (!provider || !provider.enabled) {
        throw new ApiError(
          409,
          'provider_unavailable',
          'El proveedor del agente no está disponible.',
        );
      }

      // Presupuesto diario del workspace (protección de abuso económico).
      const limits = await usageRepo.getWorkspaceLimits(db, ctx.workspace.id);
      const since = startOfUtcDay();
      const [runsToday, tokensToday] = await Promise.all([
        runsRepo.countRunsSince(db, ctx.workspace.id, since),
        runsRepo.sumTokensSince(db, ctx.workspace.id, since),
      ]);
      if (runsToday >= limits.maxRunsPerDay || tokensToday >= limits.maxTokensPerDay) {
        throw new ApiError(
          429,
          'budget_exceeded',
          'Se alcanzó el límite diario de uso del workspace.',
          {
            runsToday,
            tokensToday,
            maxRunsPerDay: limits.maxRunsPerDay,
            maxTokensPerDay: limits.maxTokensPerDay,
          },
        );
      }

      const timeoutMs = version.config.limits.runTimeoutMs ?? env.LISA_RUN_TIMEOUT_MS;
      const result = await conversationsRepo.submitUserMessage(db, {
        workspaceId: ctx.workspace.id,
        conversationId: conv.id,
        agentId: agent.id,
        agentVersionId: version.id,
        config: version.config,
        userId: ctx.user.id,
        content: req.body.content,
        clientMessageId: req.body.clientMessageId,
        timeoutMs: Math.min(timeoutMs, env.LISA_RUN_TIMEOUT_MS),
      });

      // jobId = runId → encolar dos veces el mismo run no lo duplica.
      if (result.created) {
        await deps.runsQueue.add(
          'execute',
          { runId: result.runId },
          { jobId: result.runId, removeOnComplete: 1000, removeOnFail: 5000, attempts: 1 },
        );
      }
      return reply.code(result.created ? 202 : 200).send({
        message: toMessageDTO(result.message),
        runId: result.runId,
        created: result.created,
      });
    },
  );
}
