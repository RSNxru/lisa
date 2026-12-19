import { z } from 'zod';
import {
  AgentDetail,
  AgentSummary,
  AgentTemplateDTO,
  AgentVersionDetail,
  AgentVersionSummary,
  CreateAgentBody,
  ErrorResponse,
  PublishAgentBody,
  PublishAgentResponse,
  UpdateAgentBody,
} from '@lisa/contracts';
import { agentsRepo, providersRepo, usageRepo } from '@lisa/db';
import type { AgentConfig } from '@lisa/domain';
import {
  AGENT_TEMPLATES,
  AgentSlug,
  defaultAgentConfig,
  findTemplate,
  publishBlockers,
} from '@lisa/domain';
import { buildSystemPrompt } from '@lisa/runtime';
import type { App, AppDeps } from '../context';
import { toAgentDetail, toAgentSummary } from '../dto';
import { ApiError, badRequest, conflict, notFound } from '../lib/errors';
import { authorize, needs } from '../plugins/auth';

const IdParams = z.object({ id: z.string().uuid() });
const VersionParams = z.object({ id: z.string().uuid(), versionId: z.string().uuid() });

export async function agentRoutes(app: App, deps: AppDeps) {
  const { db } = deps;

  async function loadDetail(workspaceId: string, agentId: string) {
    const agent = await agentsRepo.getAgent(db, workspaceId, agentId);
    if (!agent) throw notFound('Agente');
    const v = agent.publishedVersionId
      ? await agentsRepo.getVersion(db, workspaceId, agent.publishedVersionId)
      : null;
    return {
      agent,
      version: v,
      dto: toAgentDetail(
        agent,
        v
          ? {
              versionId: v.id,
              version: v.version,
              publishedAt: v.publishedAt,
              configSha256: v.configSha256,
            }
          : null,
      ),
    };
  }

  /** El providerId referenciado debe existir en el MISMO workspace. */
  async function assertProviderInWorkspace(workspaceId: string, config: AgentConfig) {
    if (!config.model.providerId) return null;
    const p = await providersRepo.getProvider(db, workspaceId, config.model.providerId);
    if (!p) throw badRequest('El proveedor seleccionado no existe en este workspace.');
    return p;
  }

  async function audit(
    ctx: { workspace: { id: string }; user: { id: string } },
    action: string,
    targetId: string,
    req: { ip: string; id: string },
    metadata: Record<string, unknown> = {},
  ) {
    await usageRepo.insertAudit(db, {
      workspaceId: ctx.workspace.id,
      actorUserId: ctx.user.id,
      action,
      targetType: 'agent',
      targetId,
      metadata,
      ip: req.ip,
      requestId: req.id,
    });
  }

  app.get(
    '/v1/agents/templates',
    {
      preHandler: needs('agents:read'),
      schema: {
        tags: ['agents'],
        response: { 200: z.object({ items: z.array(AgentTemplateDTO) }) },
      },
    },
    async () => ({
      items: AGENT_TEMPLATES.map(({ key, label, summary }) => ({ key, label, summary })),
    }),
  );

  app.get(
    '/v1/agents',
    {
      preHandler: needs('agents:read'),
      schema: {
        tags: ['agents'],
        querystring: z.object({ includeArchived: z.enum(['true', 'false']).optional() }),
        response: { 200: z.object({ items: z.array(AgentSummary) }) },
      },
    },
    async (req) => {
      const ctx = authorize(req, 'agents:read');
      const rows = await agentsRepo.listAgents(db, ctx.workspace.id, {
        includeArchived: req.query.includeArchived === 'true',
      });
      return {
        items: rows.map((r) =>
          toAgentSummary(
            r.agent,
            r.publishedVersion !== null &&
              r.publishedAt &&
              r.publishedSha &&
              r.agent.publishedVersionId
              ? {
                  versionId: r.agent.publishedVersionId,
                  version: r.publishedVersion,
                  publishedAt: r.publishedAt,
                  configSha256: r.publishedSha,
                }
              : null,
          ),
        ),
      };
    },
  );

  app.post(
    '/v1/agents',
    {
      preHandler: needs('agents:write'),
      schema: {
        tags: ['agents'],
        body: CreateAgentBody,
        response: { 201: AgentDetail, 400: ErrorResponse, 409: ErrorResponse },
      },
    },
    async (req, reply) => {
      const ctx = authorize(req, 'agents:write');
      const template = req.body.templateKey ? findTemplate(req.body.templateKey) : undefined;
      if (req.body.templateKey && !template) throw badRequest('Plantilla desconocida.');
      const config = template ? template.build() : defaultAgentConfig(req.body.name);
      config.profile.name = req.body.name;
      try {
        const agent = await agentsRepo.createAgent(db, {
          workspaceId: ctx.workspace.id,
          slug: req.body.slug,
          config,
          userId: ctx.user.id,
        });
        await audit(ctx, 'agent.create', agent.id, req, { template: template?.key ?? null });
        return reply.code(201).send(toAgentDetail(agent, null));
      } catch (err) {
        if (isUnique(err)) throw conflict('Ya existe un agente con ese slug en el workspace.');
        throw err;
      }
    },
  );

  app.get(
    '/v1/agents/:id',
    {
      preHandler: needs('agents:read'),
      schema: {
        tags: ['agents'],
        params: IdParams,
        response: { 200: AgentDetail, 404: ErrorResponse },
      },
    },
    async (req) => {
      const ctx = authorize(req, 'agents:read');
      return (await loadDetail(ctx.workspace.id, req.params.id)).dto;
    },
  );

  app.patch(
    '/v1/agents/:id',
    {
      preHandler: needs('agents:write'),
      schema: {
        tags: ['agents'],
        params: IdParams,
        body: UpdateAgentBody,
        response: { 200: AgentDetail, 400: ErrorResponse, 404: ErrorResponse, 409: ErrorResponse },
      },
    },
    async (req) => {
      const ctx = authorize(req, 'agents:write');
      const existing = await agentsRepo.getAgent(db, ctx.workspace.id, req.params.id);
      if (!existing) throw notFound('Agente');
      if (existing.status === 'archived') throw conflict('El agente está archivado.');
      await assertProviderInWorkspace(ctx.workspace.id, req.body.config);
      const updated = await agentsRepo.updateDraft(db, {
        workspaceId: ctx.workspace.id,
        agentId: req.params.id,
        expectedRevision: req.body.revision,
        config: req.body.config,
        userId: ctx.user.id,
      });
      if (!updated) {
        throw conflict(
          'El borrador cambió desde que lo abriste. Recarga para ver la última versión.',
          'revision_conflict',
        );
      }
      await audit(ctx, 'agent.draft_update', updated.id, req, { revision: updated.draftRevision });
      return (await loadDetail(ctx.workspace.id, updated.id)).dto;
    },
  );

  app.post(
    '/v1/agents/:id/publish',
    {
      preHandler: needs('agents:publish'),
      schema: {
        tags: ['agents'],
        params: IdParams,
        body: PublishAgentBody,
        response: {
          200: PublishAgentResponse,
          400: ErrorResponse,
          404: ErrorResponse,
          409: ErrorResponse,
        },
      },
    },
    async (req) => {
      const ctx = authorize(req, 'agents:publish');
      const agent = await agentsRepo.getAgent(db, ctx.workspace.id, req.params.id);
      if (!agent) throw notFound('Agente');
      if (agent.status === 'archived') throw conflict('El agente está archivado.');
      const blockers = publishBlockers(agent.draftConfig);
      if (blockers.length)
        throw badRequest('El borrador no puede publicarse todavía.', { blockers });
      const provider = await assertProviderInWorkspace(ctx.workspace.id, agent.draftConfig);
      if (!provider?.enabled) throw badRequest('El proveedor seleccionado está deshabilitado.');
      const model = await providersRepo.findModel(
        db,
        ctx.workspace.id,
        provider.id,
        agent.draftConfig.model.model!,
      );
      if (!model || !model.enabled) {
        throw badRequest(
          'El modelo no está registrado o habilitado en el Model Hub para ese proveedor.',
        );
      }

      const result = await agentsRepo.publishAgent(db, {
        workspaceId: ctx.workspace.id,
        agentId: agent.id,
        expectedRevision: req.body.revision,
        userId: ctx.user.id,
        note: req.body.note ?? null,
      });
      if (!result.ok) {
        if (result.reason === 'not_found') throw notFound('Agente');
        throw conflict(
          'El borrador cambió antes de publicar. Recarga y revisa.',
          'revision_conflict',
        );
      }
      if (result.created) {
        await audit(ctx, 'agent.publish', agent.id, req, {
          version: result.version.version,
          configSha256: result.version.configSha256,
        });
      }
      const detail = await loadDetail(ctx.workspace.id, agent.id);
      return {
        agent: detail.dto,
        version: { id: result.version.id, version: result.version.version },
        created: result.created,
      };
    },
  );

  for (const [path, status] of [
    ['archive', 'archived'],
    ['unarchive', 'active'],
  ] as const) {
    app.post(
      `/v1/agents/:id/${path}`,
      {
        preHandler: needs('agents:write'),
        schema: {
          tags: ['agents'],
          params: IdParams,
          response: { 200: AgentDetail, 404: ErrorResponse },
        },
      },
      async (req) => {
        const ctx = authorize(req, 'agents:write');
        const row = await agentsRepo.setAgentStatus(
          db,
          ctx.workspace.id,
          req.params.id,
          status,
          ctx.user.id,
        );
        if (!row) throw notFound('Agente');
        await audit(ctx, `agent.${path}`, row.id, req);
        return (await loadDetail(ctx.workspace.id, row.id)).dto;
      },
    );
  }

  app.post(
    '/v1/agents/:id/duplicate',
    {
      preHandler: needs('agents:write'),
      schema: {
        tags: ['agents'],
        params: IdParams,
        body: z.object({ slug: AgentSlug, name: z.string().trim().min(1).max(80) }),
        response: { 201: AgentDetail, 404: ErrorResponse, 409: ErrorResponse },
      },
    },
    async (req, reply) => {
      const ctx = authorize(req, 'agents:write');
      const source = await agentsRepo.getAgent(db, ctx.workspace.id, req.params.id);
      if (!source) throw notFound('Agente');
      const config = structuredClone(source.draftConfig);
      config.profile.name = req.body.name;
      try {
        const agent = await agentsRepo.createAgent(db, {
          workspaceId: ctx.workspace.id,
          slug: req.body.slug,
          config,
          userId: ctx.user.id,
        });
        await audit(ctx, 'agent.duplicate', agent.id, req, { sourceAgentId: source.id });
        return reply.code(201).send(toAgentDetail(agent, null));
      } catch (err) {
        if (isUnique(err)) throw conflict('Ya existe un agente con ese slug en el workspace.');
        throw err;
      }
    },
  );

  app.get(
    '/v1/agents/:id/versions',
    {
      preHandler: needs('agents:read'),
      schema: {
        tags: ['agents'],
        params: IdParams,
        response: { 200: z.object({ items: z.array(AgentVersionSummary) }), 404: ErrorResponse },
      },
    },
    async (req) => {
      const ctx = authorize(req, 'agents:read');
      const agent = await agentsRepo.getAgent(db, ctx.workspace.id, req.params.id);
      if (!agent) throw notFound('Agente');
      const rows = await agentsRepo.listVersions(db, ctx.workspace.id, agent.id);
      return {
        items: rows.map((v) => ({
          id: v.id,
          version: v.version,
          configSha256: v.configSha256,
          note: v.note,
          publishedAt: v.publishedAt.toISOString(),
          isActive: v.id === agent.publishedVersionId,
        })),
      };
    },
  );

  app.get(
    '/v1/agents/:id/versions/:versionId',
    {
      preHandler: needs('agents:read'),
      schema: {
        tags: ['agents'],
        params: VersionParams,
        response: { 200: AgentVersionDetail, 404: ErrorResponse },
      },
    },
    async (req) => {
      const ctx = authorize(req, 'agents:read');
      const agent = await agentsRepo.getAgent(db, ctx.workspace.id, req.params.id);
      const v = await agentsRepo.getVersion(db, ctx.workspace.id, req.params.versionId);
      if (!agent || !v || v.agentId !== agent.id) throw notFound('Versión');
      return {
        id: v.id,
        version: v.version,
        configSha256: v.configSha256,
        note: v.note,
        publishedAt: v.publishedAt.toISOString(),
        isActive: v.id === agent.publishedVersionId,
        config: v.config,
      };
    },
  );

  app.post(
    '/v1/agents/:id/versions/:versionId/activate',
    {
      preHandler: needs('agents:publish'),
      schema: {
        tags: ['agents'],
        params: VersionParams,
        response: { 200: AgentDetail, 404: ErrorResponse },
      },
    },
    async (req) => {
      const ctx = authorize(req, 'agents:publish');
      const v = await agentsRepo.activateVersion(db, {
        workspaceId: ctx.workspace.id,
        agentId: req.params.id,
        versionId: req.params.versionId,
        userId: ctx.user.id,
      });
      if (!v) throw notFound('Versión');
      await audit(ctx, 'agent.rollback', req.params.id, req, { version: v.version });
      return (await loadDetail(ctx.workspace.id, req.params.id)).dto;
    },
  );

  app.get(
    '/v1/agents/:id/system-prompt',
    {
      preHandler: needs('agents:read'),
      schema: {
        tags: ['agents'],
        params: IdParams,
        querystring: z.object({ source: z.enum(['draft', 'published']).default('draft') }),
        response: {
          200: z.object({ source: z.enum(['draft', 'published']), systemPrompt: z.string() }),
          404: ErrorResponse,
        },
      },
    },
    async (req) => {
      const ctx = authorize(req, 'agents:read');
      const { agent, version } = await loadDetail(ctx.workspace.id, req.params.id);
      if (req.query.source === 'published') {
        if (!version)
          throw new ApiError(404, 'agent_not_published', 'El agente no tiene versión publicada.');
        return { source: 'published' as const, systemPrompt: buildSystemPrompt(version.config) };
      }
      return { source: 'draft' as const, systemPrompt: buildSystemPrompt(agent.draftConfig) };
    },
  );
}

export function isUnique(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === '23505' || e?.cause?.code === '23505';
}
