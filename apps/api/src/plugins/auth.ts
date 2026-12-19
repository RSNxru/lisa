import type { FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import type { Permission, Role } from '@lisa/domain';
import { can } from '@lisa/domain';
import { identityRepo } from '@lisa/db';
import type { AppDeps } from '../context';
import { hashToken } from '@lisa/security';
import { ApiError, forbidden, unauthenticated } from '../lib/errors';

/**
 * Resolución de identidad y protección CSRF.
 *  - Sesión: cookie HttpOnly → SHA-256 → fila `sessions` vigente + usuario activo.
 *  - Rol: SIEMPRE desde `memberships` en cada request (revocación inmediata).
 *  - CSRF: mutaciones con cookie exigen Origin permitido y Content-Type JSON.
 */

export const SESSION_ABSOLUTE_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_IDLE_MS = 12 * 60 * 60 * 1000;
const SESSION_TOUCH_MS = 15 * 60 * 1000;
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export interface AuthContext {
  sessionId: string;
  user: { id: string; email: string; displayName: string };
  workspace: { id: string; slug: string; name: string } | null;
  role: Role | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}

export function sessionCookieName(secure: boolean): string {
  return secure ? '__Host-lisa_session' : 'lisa_session';
}

export const authPlugin = fp<{ deps: AppDeps }>(async (app, { deps }) => {
  const cookieName = sessionCookieName(deps.env.LISA_COOKIE_SECURE);
  const allowed = new Set(deps.env.LISA_ALLOWED_ORIGINS);

  app.decorateRequest('auth', null);

  app.addHook('onRequest', async (req) => {
    const token = req.cookies[cookieName];
    if (!token) return;
    const now = new Date();
    const found = await identityRepo.findValidSession(deps.db, hashToken(token), now);
    if (!found) return;
    const { session, user } = found;
    if (now.getTime() - session.lastSeenAt.getTime() > SESSION_IDLE_MS) {
      await identityRepo.deleteSession(deps.db, session.id);
      return;
    }
    if (now.getTime() - session.lastSeenAt.getTime() > SESSION_TOUCH_MS) {
      await identityRepo.touchSession(deps.db, session.id, now);
    }

    let workspace: AuthContext['workspace'] = null;
    let role: Role | null = null;
    if (session.activeWorkspaceId) {
      const m = await identityRepo.getMembership(deps.db, user.id, session.activeWorkspaceId);
      if (m) {
        workspace = { id: m.workspace.id, slug: m.workspace.slug, name: m.workspace.name };
        role = m.role;
      }
    }
    if (!workspace) {
      const [first] = await identityRepo.listMemberships(deps.db, user.id);
      if (first) {
        workspace = {
          id: first.workspace.id,
          slug: first.workspace.slug,
          name: first.workspace.name,
        };
        role = first.role;
        await identityRepo.setSessionWorkspace(deps.db, session.id, first.workspace.id);
      }
    }

    req.auth = {
      sessionId: session.id,
      user: { id: user.id, email: user.email, displayName: user.displayName },
      workspace,
      role,
    };
  });

  // CSRF: se evalúa para toda mutación que lleve cookie de sesión (válida o no).
  app.addHook('preValidation', async (req) => {
    if (!MUTATING.has(req.method)) return;
    if (!req.cookies[cookieName]) return;
    const origin = req.headers.origin ?? originFromReferer(req.headers.referer);
    if (!origin || !allowed.has(origin)) {
      throw new ApiError(403, 'csrf_rejected', 'Origen de la petición no permitido.');
    }
    const ct = req.headers['content-type'] ?? '';
    if (!ct.toLowerCase().startsWith('application/json')) {
      throw new ApiError(
        403,
        'csrf_rejected',
        'Las mutaciones requieren Content-Type application/json.',
      );
    }
  });
});

function originFromReferer(referer: string | undefined): string | undefined {
  if (!referer) return undefined;
  try {
    return new URL(referer).origin;
  } catch {
    return undefined;
  }
}

/** Requiere sesión válida (sin exigir workspace). */
export function requireUser(req: FastifyRequest): AuthContext {
  if (!req.auth) throw unauthenticated();
  return req.auth;
}

export interface WorkspaceContext extends AuthContext {
  workspace: NonNullable<AuthContext['workspace']>;
  role: Role;
}

/** Requiere sesión + workspace activo + permiso. Deny-by-default. */
export function authorize(req: FastifyRequest, permission: Permission): WorkspaceContext {
  const auth = requireUser(req);
  if (!auth.workspace || !auth.role) throw forbidden('No perteneces a ningún workspace.');
  if (!can(auth.role, permission)) throw forbidden();
  return auth as WorkspaceContext;
}

/** preHandler declarativo para rutas. */
export function needs(permission: Permission) {
  return async (req: FastifyRequest, _reply: FastifyReply) => {
    authorize(req, permission);
  };
}
