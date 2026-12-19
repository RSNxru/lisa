import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ErrorResponse, LoginBody, MeResponse, SwitchWorkspaceBody } from '@lisa/contracts';
import { identityRepo, usageRepo } from '@lisa/db';
import { permissionsFor } from '@lisa/domain';
import type { App, AppDeps } from '../context';
import { generateToken, hashToken } from '@lisa/security';
import { ApiError, forbidden } from '../lib/errors';
import { burnPasswordTime, verifyPassword } from '../lib/passwords';
import type { AuthContext } from '../plugins/auth';
import { SESSION_ABSOLUTE_MS, requireUser, sessionCookieName } from '../plugins/auth';

const LOGIN_MAX_PER_IP_PER_MIN = 30;

export async function authRoutes(app: App, deps: AppDeps) {
  const cookieName = sessionCookieName(deps.env.LISA_COOKIE_SECURE);
  const allowedOrigins = new Set(deps.env.LISA_ALLOWED_ORIGINS);

  const buildMe = async (auth: AuthContext): Promise<z.infer<typeof MeResponse>> => {
    const memberships = await identityRepo.listMemberships(deps.db, auth.user.id);
    return {
      user: auth.user,
      workspace: auth.workspace && auth.role ? { ...auth.workspace, role: auth.role } : null,
      permissions: auth.role ? permissionsFor(auth.role) : [],
      workspaces: memberships.map((m) => ({
        id: m.workspace.id,
        slug: m.workspace.slug,
        name: m.workspace.name,
        role: m.role,
      })),
      mockProviderEnabled: deps.env.LISA_ENABLE_MOCK_PROVIDER,
      timezone: deps.env.LISA_DEFAULT_TIMEZONE,
    };
  };

  app.post(
    '/v1/auth/login',
    {
      schema: {
        tags: ['auth'],
        body: LoginBody,
        response: { 200: MeResponse, 401: ErrorResponse, 429: ErrorResponse },
      },
      config: {
        rateLimit: {
          max: 5,
          timeWindow: '1 minute',
          // preHandler: el body ya está parseado, así la clave incluye el email.
          hook: 'preHandler',
          keyGenerator: (req: FastifyRequest) =>
            `login:${req.ip}:${String((req.body as { email?: string } | undefined)?.email ?? '').toLowerCase()}`,
        },
      },
    },
    async (req, reply) => {
      // Login CSRF: si el navegador envía Origin, debe ser uno permitido.
      if (req.headers.origin && !allowedOrigins.has(req.headers.origin)) {
        throw new ApiError(403, 'csrf_rejected', 'Origen de la petición no permitido.');
      }
      // Límite adicional por IP (rociado de credenciales sobre muchos emails).
      const ipKey = `${deps.env.LISA_REDIS_PREFIX}-login-ip:${req.ip}`;
      const attempts = await deps.redis.incr(ipKey);
      if (attempts === 1) await deps.redis.expire(ipKey, 60);
      if (attempts > LOGIN_MAX_PER_IP_PER_MIN) {
        throw new ApiError(
          429,
          'rate_limited',
          'Demasiados intentos de inicio de sesión. Espera un minuto.',
        );
      }
      const { email, password } = req.body;
      const user = await identityRepo.findUserByEmail(deps.db, email);
      const ok =
        user && user.status === 'active'
          ? await verifyPassword(user.passwordHash, password)
          : (await burnPasswordTime(password), false);

      if (!user || !ok) {
        await usageRepo.insertAudit(deps.db, {
          workspaceId: null,
          actorUserId: null,
          action: 'auth.login_failed',
          targetType: 'email_sha256',
          targetId: createHash('sha256').update(email.toLowerCase()).digest('hex').slice(0, 16),
          ip: req.ip,
          requestId: req.id,
        });
        throw new ApiError(401, 'unauthenticated', 'Credenciales inválidas.');
      }

      const now = new Date();
      const [firstMembership] = await identityRepo.listMemberships(deps.db, user.id);
      const token = generateToken();
      const session = await identityRepo.createSession(deps.db, {
        tokenHash: hashToken(token),
        userId: user.id,
        activeWorkspaceId: firstMembership?.workspace.id ?? null,
        expiresAt: new Date(now.getTime() + SESSION_ABSOLUTE_MS),
        ip: req.ip,
        userAgent: req.headers['user-agent']?.slice(0, 300) ?? null,
      });
      await identityRepo.markLogin(deps.db, user.id, now);
      await usageRepo.insertAudit(deps.db, {
        workspaceId: firstMembership?.workspace.id ?? null,
        actorUserId: user.id,
        action: 'auth.login',
        ip: req.ip,
        requestId: req.id,
      });

      setSessionCookie(reply, cookieName, token, deps.env.LISA_COOKIE_SECURE);
      return buildMe({
        sessionId: session.id,
        user: { id: user.id, email: user.email, displayName: user.displayName },
        workspace: firstMembership
          ? {
              id: firstMembership.workspace.id,
              slug: firstMembership.workspace.slug,
              name: firstMembership.workspace.name,
            }
          : null,
        role: firstMembership?.role ?? null,
      });
    },
  );

  app.post(
    '/v1/auth/logout',
    { schema: { tags: ['auth'], response: { 204: z.null() } } },
    async (req, reply) => {
      if (req.auth) {
        await identityRepo.deleteSession(deps.db, req.auth.sessionId);
        await usageRepo.insertAudit(deps.db, {
          workspaceId: req.auth.workspace?.id ?? null,
          actorUserId: req.auth.user.id,
          action: 'auth.logout',
          ip: req.ip,
          requestId: req.id,
        });
      }
      reply.clearCookie(cookieName, { path: '/' });
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/v1/auth/me',
    { schema: { tags: ['auth'], response: { 200: MeResponse, 401: ErrorResponse } } },
    async (req) => buildMe(requireUser(req)),
  );

  app.post(
    '/v1/auth/workspace',
    { schema: { tags: ['auth'], body: SwitchWorkspaceBody, response: { 200: MeResponse } } },
    async (req) => {
      const auth = requireUser(req);
      const m = await identityRepo.getMembership(deps.db, auth.user.id, req.body.workspaceId);
      // Sin membresía → 403 (el usuario sabe qué IDs le pertenecen; no hay fuga).
      if (!m) throw forbidden('No perteneces a ese workspace.');
      await identityRepo.setSessionWorkspace(deps.db, auth.sessionId, m.workspace.id);
      return buildMe({
        ...auth,
        workspace: { id: m.workspace.id, slug: m.workspace.slug, name: m.workspace.name },
        role: m.role,
      });
    },
  );
}

function setSessionCookie(reply: FastifyReply, name: string, token: string, secure: boolean) {
  reply.setCookie(name, token, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: Math.floor(SESSION_ABSOLUTE_MS / 1000),
  });
}
