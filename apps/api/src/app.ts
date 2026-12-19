import { randomUUID } from 'node:crypto';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import Fastify from 'fastify';
import type { FastifyError } from 'fastify';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { LOG_REDACT_PATHS } from '@lisa/config';
import type { ErrorCode } from '@lisa/contracts';
import type { App, AppDeps } from './context';
import { ApiError } from './lib/errors';
import { authPlugin } from './plugins/auth';
import { agentRoutes } from './routes/agents';
import { authRoutes } from './routes/auth';
import { conversationRoutes } from './routes/conversations';
import { healthRoutes } from './routes/health';
import { providerRoutes } from './routes/providers';
import { runRoutes } from './routes/runs';
import { usageRoutes } from './routes/usage';

export async function buildApp(deps: AppDeps, opts: { logger?: boolean } = {}): Promise<App> {
  const app = Fastify({
    logger:
      opts.logger === false
        ? false
        : {
            level: deps.env.LISA_LOG_LEVEL,
            redact: { paths: LOG_REDACT_PATHS, censor: '[REDACTED]' },
          },
    trustProxy: deps.env.LISA_TRUST_PROXY,
    bodyLimit: 256 * 1024,
    requestIdHeader: false,
    genReqId: () => randomUUID(),
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.addHook('onSend', async (req, reply) => {
    reply.header('x-request-id', req.id);
  });

  await app.register(helmet, {
    // API JSON: CSP restrictiva; la web define la suya.
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    crossOriginResourcePolicy: { policy: 'same-origin' },
  });
  await app.register(cookie);
  await app.register(rateLimit, {
    global: true,
    max: 600,
    timeWindow: '1 minute',
    redis: deps.redis,
    nameSpace: `${deps.env.LISA_REDIS_PREFIX}-rl:`,
    errorResponseBuilder: (req, ctx) =>
      new ApiError(
        429,
        'rate_limited',
        `Demasiadas solicitudes. Reintenta en ${Math.ceil(ctx.ttl / 1000)} s.`,
      ),
  });

  if (deps.env.LISA_EXPOSE_OPENAPI) {
    await app.register(swagger, {
      openapi: {
        info: {
          title: 'LISA API',
          description: 'API privada de LISA · Intelligence Systems (NXRU).',
          version: deps.version,
        },
        components: {
          securitySchemes: {
            session: { type: 'apiKey', in: 'cookie', name: 'lisa_session' },
          },
        },
        security: [{ session: [] }],
      },
      transform: jsonSchemaTransform,
    });
  }

  app.setErrorHandler((err: FastifyError | ApiError, req, reply) => {
    const requestId = req.id;
    if (err instanceof ApiError) {
      return reply.code(err.statusCode).send({
        error: {
          code: err.code,
          message: err.message,
          requestId,
          ...(err.details ? { details: err.details } : {}),
        },
      });
    }
    const fe = err as FastifyError & { validation?: unknown };
    if (fe.validation) {
      return reply.code(400).send({
        error: {
          code: 'validation_failed' satisfies ErrorCode,
          message: 'La solicitud no cumple el formato esperado.',
          requestId,
          details: fe.validation,
        },
      });
    }
    const status =
      fe.statusCode && fe.statusCode >= 400 && fe.statusCode < 500 ? fe.statusCode : 500;
    if (status === 500) req.log.error({ err }, 'unhandled error');
    const code: ErrorCode =
      status === 429
        ? 'rate_limited'
        : status === 404
          ? 'not_found'
          : status < 500
            ? 'bad_request'
            : 'internal';
    return reply.code(status).send({
      error: {
        code,
        message: status === 500 ? 'Error interno. Usa el requestId para rastrearlo.' : fe.message,
        requestId,
      },
    });
  });

  app.setNotFoundHandler((req, reply) =>
    reply.code(404).send({
      error: { code: 'not_found', message: 'Ruta no encontrada.', requestId: req.id },
    }),
  );

  await app.register(authPlugin, { deps });
  await healthRoutes(app, deps);
  await authRoutes(app, deps);
  await agentRoutes(app, deps);
  await providerRoutes(app, deps);
  await conversationRoutes(app, deps);
  await runRoutes(app, deps);
  await usageRoutes(app, deps);

  if (deps.env.LISA_EXPOSE_OPENAPI) {
    app.get('/v1/openapi.json', { schema: { hide: true } }, async () => app.swagger());
  }

  return app;
}
