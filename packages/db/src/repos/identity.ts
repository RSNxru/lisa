import { and, eq, gt, lt, sql } from 'drizzle-orm';
import type { Role } from '@lisa/domain';
import type { DbOrTx } from '../client';
import { memberships, sessions, users, workspaceLimits, workspaces } from '../schema';

export async function findUserByEmail(db: DbOrTx, email: string) {
  const rows = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = lower(${email})`)
    .limit(1);
  return rows[0] ?? null;
}

export async function createUser(
  db: DbOrTx,
  input: { email: string; displayName: string; passwordHash: string },
) {
  const [row] = await db
    .insert(users)
    .values({
      email: input.email.trim(),
      displayName: input.displayName,
      passwordHash: input.passwordHash,
    })
    .returning();
  return row!;
}

export async function setUserPassword(db: DbOrTx, userId: string, passwordHash: string) {
  await db.update(users).set({ passwordHash, updatedAt: new Date() }).where(eq(users.id, userId));
}

export async function createWorkspace(db: DbOrTx, input: { slug: string; name: string }) {
  const [ws] = await db.insert(workspaces).values(input).returning();
  await db.insert(workspaceLimits).values({ workspaceId: ws!.id });
  return ws!;
}

export async function findWorkspaceBySlug(db: DbOrTx, slug: string) {
  const rows = await db.select().from(workspaces).where(eq(workspaces.slug, slug)).limit(1);
  return rows[0] ?? null;
}

export async function upsertMembership(
  db: DbOrTx,
  workspaceId: string,
  userId: string,
  role: Role,
) {
  await db
    .insert(memberships)
    .values({ workspaceId, userId, role })
    .onConflictDoUpdate({ target: [memberships.workspaceId, memberships.userId], set: { role } });
}

export async function getMembership(db: DbOrTx, userId: string, workspaceId: string) {
  const rows = await db
    .select({ role: memberships.role, workspace: workspaces })
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .where(and(eq(memberships.userId, userId), eq(memberships.workspaceId, workspaceId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function listMemberships(db: DbOrTx, userId: string) {
  return db
    .select({ role: memberships.role, workspace: workspaces })
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .where(eq(memberships.userId, userId))
    .orderBy(workspaces.name);
}

// ───────────── sesiones ─────────────

export async function createSession(
  db: DbOrTx,
  input: {
    tokenHash: string;
    userId: string;
    activeWorkspaceId: string | null;
    expiresAt: Date;
    ip: string | null;
    userAgent: string | null;
  },
) {
  const [row] = await db.insert(sessions).values(input).returning();
  return row!;
}

/** Sesión vigente + usuario activo. Sesiones expiradas o usuarios deshabilitados → null. */
export async function findValidSession(db: DbOrTx, tokenHash: string, now: Date) {
  const rows = await db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        gt(sessions.expiresAt, now),
        eq(users.status, 'active'),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function touchSession(db: DbOrTx, sessionId: string, now: Date) {
  await db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, sessionId));
}

export async function setSessionWorkspace(db: DbOrTx, sessionId: string, workspaceId: string) {
  await db
    .update(sessions)
    .set({ activeWorkspaceId: workspaceId })
    .where(eq(sessions.id, sessionId));
}

export async function deleteSession(db: DbOrTx, sessionId: string) {
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}

export async function deleteUserSessions(db: DbOrTx, userId: string) {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

export async function deleteExpiredSessions(db: DbOrTx, now: Date) {
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
}

export async function markLogin(db: DbOrTx, userId: string, now: Date) {
  await db.update(users).set({ lastLoginAt: now }).where(eq(users.id, userId));
}
