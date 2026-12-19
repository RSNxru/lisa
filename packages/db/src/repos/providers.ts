import { and, asc, eq } from 'drizzle-orm';
import type { DbOrTx } from '../client';
import type { ModelCapabilities, ModelPricing, ProviderKind } from '../schema';
import { models, providerCredentials, providers } from '../schema';

export type ProviderRow = typeof providers.$inferSelect;
export type ModelRow = typeof models.$inferSelect;

export async function listProviders(db: DbOrTx, workspaceId: string) {
  return db
    .select({
      provider: providers,
      credentialUpdatedAt: providerCredentials.updatedAt,
      credentialKeyId: providerCredentials.keyId,
    })
    .from(providers)
    .leftJoin(
      providerCredentials,
      and(
        eq(providerCredentials.workspaceId, providers.workspaceId),
        eq(providerCredentials.providerId, providers.id),
      ),
    )
    .where(eq(providers.workspaceId, workspaceId))
    .orderBy(asc(providers.name));
}

export async function getProvider(db: DbOrTx, workspaceId: string, providerId: string) {
  const rows = await db
    .select()
    .from(providers)
    .where(and(eq(providers.workspaceId, workspaceId), eq(providers.id, providerId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function createProvider(
  db: DbOrTx,
  input: {
    workspaceId: string;
    kind: ProviderKind;
    name: string;
    baseUrl: string | null;
    userId: string | null;
  },
) {
  const [row] = await db
    .insert(providers)
    .values({
      workspaceId: input.workspaceId,
      kind: input.kind,
      name: input.name,
      baseUrl: input.baseUrl,
      createdBy: input.userId,
    })
    .returning();
  return row!;
}

export async function updateProvider(
  db: DbOrTx,
  workspaceId: string,
  providerId: string,
  patch: { name?: string; baseUrl?: string | null; enabled?: boolean },
) {
  const [row] = await db
    .update(providers)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(providers.workspaceId, workspaceId), eq(providers.id, providerId)))
    .returning();
  return row ?? null;
}

export async function recordProviderTest(
  db: DbOrTx,
  workspaceId: string,
  providerId: string,
  result: { ok: boolean; message: string },
) {
  await db
    .update(providers)
    .set({ lastTestAt: new Date(), lastTestOk: result.ok, lastTestMessage: result.message })
    .where(and(eq(providers.workspaceId, workspaceId), eq(providers.id, providerId)));
}

// ───────────── credenciales (solo ciphertext; jamás se devuelven a la API) ─────────────

export async function upsertCredential(
  db: DbOrTx,
  input: {
    id: string;
    workspaceId: string;
    providerId: string;
    ciphertext: string;
    keyId: string;
    userId: string;
  },
) {
  await db
    .insert(providerCredentials)
    .values({
      id: input.id,
      workspaceId: input.workspaceId,
      providerId: input.providerId,
      ciphertext: input.ciphertext,
      keyId: input.keyId,
      createdBy: input.userId,
    })
    .onConflictDoUpdate({
      target: providerCredentials.providerId,
      set: {
        id: input.id,
        ciphertext: input.ciphertext,
        keyId: input.keyId,
        createdBy: input.userId,
        updatedAt: new Date(),
      },
    });
}

export async function deleteCredential(db: DbOrTx, workspaceId: string, providerId: string) {
  await db
    .delete(providerCredentials)
    .where(
      and(
        eq(providerCredentials.workspaceId, workspaceId),
        eq(providerCredentials.providerId, providerId),
      ),
    );
}

/** Uso exclusivo server-side (worker / prueba de conexión). */
export async function getCredentialCiphertext(db: DbOrTx, workspaceId: string, providerId: string) {
  const rows = await db
    .select({ id: providerCredentials.id, ciphertext: providerCredentials.ciphertext })
    .from(providerCredentials)
    .where(
      and(
        eq(providerCredentials.workspaceId, workspaceId),
        eq(providerCredentials.providerId, providerId),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

// ───────────── catálogo de modelos ─────────────

export async function listModels(db: DbOrTx, workspaceId: string, providerId?: string) {
  const where = providerId
    ? and(eq(models.workspaceId, workspaceId), eq(models.providerId, providerId))
    : eq(models.workspaceId, workspaceId);
  return db.select().from(models).where(where).orderBy(asc(models.modelId));
}

export async function findModel(
  db: DbOrTx,
  workspaceId: string,
  providerId: string,
  modelId: string,
) {
  const rows = await db
    .select()
    .from(models)
    .where(
      and(
        eq(models.workspaceId, workspaceId),
        eq(models.providerId, providerId),
        eq(models.modelId, modelId),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function upsertModel(
  db: DbOrTx,
  input: {
    workspaceId: string;
    providerId: string;
    modelId: string;
    displayName: string;
    capabilities: ModelCapabilities;
    contextWindow: number | null;
    maxOutputTokens: number | null;
    pricing: ModelPricing | null;
    source: 'declared' | 'detected';
    enabled?: boolean;
  },
) {
  const [row] = await db
    .insert(models)
    .values(input)
    .onConflictDoUpdate({
      target: [models.providerId, models.modelId],
      set: {
        displayName: input.displayName,
        capabilities: input.capabilities,
        contextWindow: input.contextWindow,
        maxOutputTokens: input.maxOutputTokens,
        pricing: input.pricing,
        enabled: input.enabled ?? true,
        updatedAt: new Date(),
      },
    })
    .returning();
  return row!;
}

export async function deleteModel(db: DbOrTx, workspaceId: string, id: string) {
  const rows = await db
    .delete(models)
    .where(and(eq(models.workspaceId, workspaceId), eq(models.id, id)))
    .returning({ id: models.id });
  return rows.length > 0;
}
