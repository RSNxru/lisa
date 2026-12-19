import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  CreateProviderBody,
  ErrorResponse,
  ModelDTO,
  ProviderDTO,
  ProviderTestResponse,
  SetCredentialBody,
  UpdateProviderBody,
  UpsertModelBody,
} from '@lisa/contracts';
import { providersRepo, usageRepo } from '@lisa/db';
import type { LlmProvider } from '@lisa/providers';
import {
  MOCK_MODELS,
  ProviderError,
  ProviderUnavailableError,
  UnsafeDestinationError,
  assertSafeBaseUrl,
  createProvider,
} from '@lisa/providers';
import type { App, AppDeps } from '../context';
import { toModelDTO, toProviderDTO } from '../dto';
import { ApiError, badRequest, conflict, notFound } from '../lib/errors';
import { authorize, needs } from '../plugins/auth';
import { isUnique } from './agents';

const IdParams = z.object({ id: z.string().uuid() });
const TEST_TIMEOUT_MS = 10_000;

export async function providerRoutes(app: App, deps: AppDeps) {
  const { db, env } = deps;
  const policy = {
    mockEnabled: env.LISA_ENABLE_MOCK_PROVIDER,
    allowPrivateHosts: env.LISA_ALLOW_PRIVATE_PROVIDER_HOSTS,
  };

  function checkBaseUrl(url: string) {
    try {
      assertSafeBaseUrl(url, { allowPrivate: policy.allowPrivateHosts });
    } catch (err) {
      if (err instanceof UnsafeDestinationError)
        throw badRequest(`URL base rechazada: ${err.message}`);
      throw err;
    }
  }

  async function dto(workspaceId: string, providerId: string) {
    const rows = await providersRepo.listProviders(db, workspaceId);
    const row = rows.find((r) => r.provider.id === providerId);
    if (!row) throw notFound('Proveedor');
    return toProviderDTO(row.provider, row.credentialUpdatedAt);
  }

  /** Instancia el adaptador descifrando la credencial solo en memoria del servidor. */
  async function instantiate(
    workspaceId: string,
    provider: providersRepo.ProviderRow,
  ): Promise<LlmProvider> {
    let apiKey: string | null = null;
    const cred = await providersRepo.getCredentialCiphertext(db, workspaceId, provider.id);
    if (cred) {
      apiKey = deps.secretBox.decrypt(cred.ciphertext, { workspaceId, credentialId: cred.id });
    }
    return createProvider({ kind: provider.kind, baseUrl: provider.baseUrl, apiKey }, policy);
  }

  const audit = (
    ctx: { workspace: { id: string }; user: { id: string } },
    action: string,
    targetId: string,
    req: { ip: string; id: string },
    metadata: Record<string, unknown> = {},
  ) =>
    usageRepo.insertAudit(db, {
      workspaceId: ctx.workspace.id,
      actorUserId: ctx.user.id,
      action,
      targetType: 'provider',
      targetId,
      metadata,
      ip: req.ip,
      requestId: req.id,
    });

  app.get(
    '/v1/providers',
    {
      preHandler: needs('providers:read'),
      schema: { tags: ['providers'], response: { 200: z.object({ items: z.array(ProviderDTO) }) } },
    },
    async (req) => {
      const ctx = authorize(req, 'providers:read');
      const rows = await providersRepo.listProviders(db, ctx.workspace.id);
      return { items: rows.map((r) => toProviderDTO(r.provider, r.credentialUpdatedAt)) };
    },
  );

  app.post(
    '/v1/providers',
    {
      preHandler: needs('providers:write'),
      schema: {
        tags: ['providers'],
        body: CreateProviderBody,
        response: { 201: ProviderDTO, 400: ErrorResponse, 409: ErrorResponse },
      },
    },
    async (req, reply) => {
      const ctx = authorize(req, 'providers:write');
      const body = req.body;
      if (body.kind === 'mock' && !policy.mockEnabled) {
        throw badRequest('El proveedor mock está deshabilitado en este entorno.');
      }
      if (body.kind === 'openai_compatible') checkBaseUrl(body.baseUrl);
      try {
        const provider = await db.transaction(async (tx) => {
          const p = await providersRepo.createProvider(tx, {
            workspaceId: ctx.workspace.id,
            kind: body.kind,
            name: body.name,
            baseUrl: body.kind === 'openai_compatible' ? body.baseUrl.replace(/\/+$/, '') : null,
            userId: ctx.user.id,
          });
          if (body.kind === 'mock') {
            for (const m of MOCK_MODELS) {
              await providersRepo.upsertModel(tx, {
                workspaceId: ctx.workspace.id,
                providerId: p.id,
                modelId: m.id,
                displayName: 'LISA Mock (simulado)',
                capabilities: {
                  text: true,
                  vision: false,
                  audio: false,
                  structuredOutput: false,
                  toolCalling: false,
                  streaming: true,
                  embeddings: false,
                },
                contextWindow: 32_000,
                maxOutputTokens: 4_096,
                pricing: null,
                source: 'declared',
              });
            }
          }
          return p;
        });
        await audit(ctx, 'provider.create', provider.id, req, { kind: provider.kind });
        return reply.code(201).send(await dto(ctx.workspace.id, provider.id));
      } catch (err) {
        if (isUnique(err)) throw conflict('Ya existe un proveedor con ese nombre.');
        throw err;
      }
    },
  );

  app.patch(
    '/v1/providers/:id',
    {
      preHandler: needs('providers:write'),
      schema: {
        tags: ['providers'],
        params: IdParams,
        body: UpdateProviderBody,
        response: { 200: ProviderDTO, 400: ErrorResponse, 404: ErrorResponse },
      },
    },
    async (req) => {
      const ctx = authorize(req, 'providers:write');
      const existing = await providersRepo.getProvider(db, ctx.workspace.id, req.params.id);
      if (!existing) throw notFound('Proveedor');
      if (req.body.baseUrl !== undefined) {
        if (existing.kind !== 'openai_compatible')
          throw badRequest('Este proveedor no usa URL base.');
        checkBaseUrl(req.body.baseUrl);
      }
      await providersRepo.updateProvider(db, ctx.workspace.id, existing.id, {
        ...(req.body.name !== undefined ? { name: req.body.name } : {}),
        ...(req.body.baseUrl !== undefined
          ? { baseUrl: req.body.baseUrl.replace(/\/+$/, '') }
          : {}),
        ...(req.body.enabled !== undefined ? { enabled: req.body.enabled } : {}),
      });
      await audit(ctx, 'provider.update', existing.id, req, { fields: Object.keys(req.body) });
      return dto(ctx.workspace.id, existing.id);
    },
  );

  app.put(
    '/v1/providers/:id/credential',
    {
      preHandler: needs('providers:write'),
      schema: {
        tags: ['providers'],
        params: IdParams,
        body: SetCredentialBody,
        response: { 200: ProviderDTO, 400: ErrorResponse, 404: ErrorResponse },
      },
    },
    async (req) => {
      const ctx = authorize(req, 'providers:write');
      const provider = await providersRepo.getProvider(db, ctx.workspace.id, req.params.id);
      if (!provider) throw notFound('Proveedor');
      if (provider.kind === 'mock') throw badRequest('El proveedor mock no usa credenciales.');
      const credentialId = randomUUID();
      const ciphertext = deps.secretBox.encrypt(req.body.apiKey, {
        workspaceId: ctx.workspace.id,
        credentialId,
      });
      await providersRepo.upsertCredential(db, {
        id: credentialId,
        workspaceId: ctx.workspace.id,
        providerId: provider.id,
        ciphertext,
        keyId: deps.secretBox.keyId,
        userId: ctx.user.id,
      });
      // Nunca se registra el valor; solo el hecho y la clave de cifrado usada.
      await audit(ctx, 'provider.credential_set', provider.id, req, {
        keyId: deps.secretBox.keyId,
      });
      return dto(ctx.workspace.id, provider.id);
    },
  );

  app.delete(
    '/v1/providers/:id/credential',
    {
      preHandler: needs('providers:write'),
      schema: {
        tags: ['providers'],
        params: IdParams,
        response: { 200: ProviderDTO, 404: ErrorResponse },
      },
    },
    async (req) => {
      const ctx = authorize(req, 'providers:write');
      const provider = await providersRepo.getProvider(db, ctx.workspace.id, req.params.id);
      if (!provider) throw notFound('Proveedor');
      await providersRepo.deleteCredential(db, ctx.workspace.id, provider.id);
      await audit(ctx, 'provider.credential_delete', provider.id, req);
      return dto(ctx.workspace.id, provider.id);
    },
  );

  app.post(
    '/v1/providers/:id/test',
    {
      preHandler: needs('providers:test'),
      schema: {
        tags: ['providers'],
        description: 'Prueba de conexión acotada: GET /models (no genera tokens).',
        params: IdParams,
        response: { 200: ProviderTestResponse, 404: ErrorResponse },
      },
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (req) => {
      const ctx = authorize(req, 'providers:test');
      const provider = await providersRepo.getProvider(db, ctx.workspace.id, req.params.id);
      if (!provider) throw notFound('Proveedor');
      const started = Date.now();
      let result: { ok: boolean; message: string; detectedModels: string[] };
      try {
        const adapter = await instantiate(ctx.workspace.id, provider);
        const found = await adapter.listModels(AbortSignal.timeout(TEST_TIMEOUT_MS));
        result = {
          ok: true,
          message: `Conexión correcta: ${found.length} modelo(s) informados por el proveedor.`,
          detectedModels: found.map((m) => m.id).slice(0, 200),
        };
      } catch (err) {
        const message =
          err instanceof ProviderError || err instanceof ProviderUnavailableError
            ? err.message
            : err instanceof UnsafeDestinationError
              ? `Destino rechazado: ${err.message}`
              : 'Error inesperado al probar la conexión.';
        result = { ok: false, message, detectedModels: [] };
      }
      await providersRepo.recordProviderTest(db, ctx.workspace.id, provider.id, {
        ok: result.ok,
        message: result.message,
      });
      await audit(ctx, 'provider.test', provider.id, req, { ok: result.ok });
      return { ...result, latencyMs: Date.now() - started };
    },
  );

  // ───────────── catálogo de modelos ─────────────

  app.get(
    '/v1/models',
    {
      preHandler: needs('providers:read'),
      schema: {
        tags: ['providers'],
        querystring: z.object({ providerId: z.string().uuid().optional() }),
        response: { 200: z.object({ items: z.array(ModelDTO) }) },
      },
    },
    async (req) => {
      const ctx = authorize(req, 'providers:read');
      const rows = await providersRepo.listModels(db, ctx.workspace.id, req.query.providerId);
      return { items: rows.map(toModelDTO) };
    },
  );

  app.post(
    '/v1/providers/:id/models',
    {
      preHandler: needs('providers:write'),
      schema: {
        tags: ['providers'],
        description: 'Declara (o actualiza) un modelo y sus capacidades de forma explícita.',
        params: IdParams,
        body: UpsertModelBody,
        response: { 200: ModelDTO, 404: ErrorResponse },
      },
    },
    async (req) => {
      const ctx = authorize(req, 'providers:write');
      const provider = await providersRepo.getProvider(db, ctx.workspace.id, req.params.id);
      if (!provider) throw notFound('Proveedor');
      const row = await providersRepo.upsertModel(db, {
        workspaceId: ctx.workspace.id,
        providerId: provider.id,
        modelId: req.body.modelId,
        displayName: req.body.displayName,
        capabilities: req.body.capabilities,
        contextWindow: req.body.contextWindow,
        maxOutputTokens: req.body.maxOutputTokens,
        pricing: req.body.pricing,
        source: 'declared',
        enabled: req.body.enabled,
      });
      await audit(ctx, 'model.upsert', provider.id, req, { modelId: row.modelId });
      return toModelDTO(row);
    },
  );

  app.post(
    '/v1/providers/:id/models/import',
    {
      preHandler: needs('providers:write'),
      schema: {
        tags: ['providers'],
        description:
          'Importa modelos detectados por GET /models. Capacidades conservadoras (texto+streaming); ajusta después.',
        params: IdParams,
        body: z.object({ modelIds: z.array(z.string().min(1).max(200)).min(1).max(50) }),
        response: {
          200: z.object({ items: z.array(ModelDTO) }),
          400: ErrorResponse,
          404: ErrorResponse,
        },
      },
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (req) => {
      const ctx = authorize(req, 'providers:write');
      const provider = await providersRepo.getProvider(db, ctx.workspace.id, req.params.id);
      if (!provider) throw notFound('Proveedor');
      let detected: string[];
      try {
        const adapter = await instantiate(ctx.workspace.id, provider);
        detected = (await adapter.listModels(AbortSignal.timeout(TEST_TIMEOUT_MS))).map(
          (m) => m.id,
        );
      } catch (err) {
        throw new ApiError(
          502,
          'provider_unavailable',
          err instanceof Error ? err.message : 'No se pudo consultar al proveedor.',
        );
      }
      const missing = req.body.modelIds.filter((id) => !detected.includes(id));
      if (missing.length) throw badRequest('Modelos no informados por el proveedor.', { missing });
      const items = [];
      for (const modelId of req.body.modelIds) {
        const existing = await providersRepo.findModel(db, ctx.workspace.id, provider.id, modelId);
        if (existing) {
          items.push(existing);
          continue;
        }
        items.push(
          await providersRepo.upsertModel(db, {
            workspaceId: ctx.workspace.id,
            providerId: provider.id,
            modelId,
            displayName: modelId,
            capabilities: {
              text: true,
              vision: false,
              audio: false,
              structuredOutput: false,
              toolCalling: false,
              streaming: true,
              embeddings: false,
            },
            contextWindow: null,
            maxOutputTokens: null,
            pricing: null,
            source: 'detected',
          }),
        );
      }
      await audit(ctx, 'model.import', provider.id, req, { modelIds: req.body.modelIds });
      return { items: items.map(toModelDTO) };
    },
  );

  app.delete(
    '/v1/models/:id',
    {
      preHandler: needs('providers:write'),
      schema: {
        tags: ['providers'],
        params: IdParams,
        response: { 204: z.null(), 404: ErrorResponse },
      },
    },
    async (req, reply) => {
      const ctx = authorize(req, 'providers:write');
      const ok = await providersRepo.deleteModel(db, ctx.workspace.id, req.params.id);
      if (!ok) throw notFound('Modelo');
      await audit(ctx, 'model.delete', req.params.id, req);
      return reply.code(204).send(null);
    },
  );
}
