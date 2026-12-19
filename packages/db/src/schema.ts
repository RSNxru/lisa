import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { AgentConfig, Role, RunErrorCode, RunEventType, RunStatus } from '@lisa/domain';

/**
 * Esquema Fase 1. Reglas (ADR-0003):
 *  - Toda entidad de negocio tiene workspace_id NOT NULL + UNIQUE(workspace_id, id).
 *  - FKs entre entidades de negocio son compuestas (workspace_id, x_id) → impiden
 *    relaciones cruzadas entre workspaces a nivel de base de datos.
 *  - Timestamps en UTC (timestamptz).
 */

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const createdAt = () => ts('created_at').notNull().defaultNow();

// ───────────────────────────── identity ─────────────────────────────

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    displayName: text('display_name').notNull(),
    passwordHash: text('password_hash').notNull(),
    status: text('status').$type<'active' | 'disabled'>().notNull().default('active'),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
    lastLoginAt: ts('last_login_at'),
  },
  (t) => [
    uniqueIndex('users_email_lower_uq').on(sql`lower(${t.email})`),
    check('users_status_ck', sql`${t.status} in ('active','disabled')`),
  ],
);

export const workspaces = pgTable('workspaces', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  createdAt: createdAt(),
});

export const memberships = pgTable(
  'memberships',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').$type<Role>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.userId] }),
    index('memberships_user_idx').on(t.userId),
    check('memberships_role_ck', sql`${t.role} in ('admin','editor','viewer')`),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** SHA-256 del token; el token en claro solo vive en la cookie del cliente. */
    tokenHash: text('token_hash').notNull().unique(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    activeWorkspaceId: uuid('active_workspace_id').references(() => workspaces.id, {
      onDelete: 'set null',
    }),
    createdAt: createdAt(),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    expiresAt: ts('expires_at').notNull(),
    ip: text('ip'),
    userAgent: text('user_agent'),
  },
  (t) => [index('sessions_user_idx').on(t.userId), index('sessions_expires_idx').on(t.expiresAt)],
);

// ───────────────────────────── models / providers ─────────────────────────────

export type ProviderKind = 'mock' | 'openai_compatible';

export const providers = pgTable(
  'providers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<ProviderKind>().notNull(),
    name: text('name').notNull(),
    baseUrl: text('base_url'),
    enabled: boolean('enabled').notNull().default(true),
    lastTestAt: ts('last_test_at'),
    lastTestOk: boolean('last_test_ok'),
    lastTestMessage: text('last_test_message'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('providers_ws_id_uq').on(t.workspaceId, t.id),
    unique('providers_ws_name_uq').on(t.workspaceId, t.name),
    check('providers_kind_ck', sql`${t.kind} in ('mock','openai_compatible')`),
  ],
);

export const providerCredentials = pgTable(
  'provider_credentials',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id').notNull(),
    providerId: uuid('provider_id').notNull(),
    /** v1.<keyId>.<iv>.<tag>.<ciphertext> — AES-256-GCM, AAD ligada a workspace+credencial. */
    ciphertext: text('ciphertext').notNull(),
    keyId: text('key_id').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('provider_credentials_provider_uq').on(t.providerId),
    foreignKey({
      name: 'provider_credentials_provider_fk',
      columns: [t.workspaceId, t.providerId],
      foreignColumns: [providers.workspaceId, providers.id],
    }).onDelete('cascade'),
  ],
);

export interface ModelCapabilities {
  text: boolean;
  vision: boolean;
  audio: boolean;
  structuredOutput: boolean;
  toolCalling: boolean;
  streaming: boolean;
  embeddings: boolean;
}

export interface ModelPricing {
  inputPerMTokUsd: number;
  outputPerMTokUsd: number;
  /** Fecha (YYYY-MM-DD) desde la que rige la tarifa declarada. */
  effectiveDate: string;
  /** De dónde se tomó la tarifa (URL o nota). */
  source: string;
}

export const models = pgTable(
  'models',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id').notNull(),
    providerId: uuid('provider_id').notNull(),
    modelId: text('model_id').notNull(),
    displayName: text('display_name').notNull(),
    capabilities: jsonb('capabilities').$type<ModelCapabilities>().notNull(),
    contextWindow: integer('context_window'),
    maxOutputTokens: integer('max_output_tokens'),
    pricing: jsonb('pricing').$type<ModelPricing | null>(),
    source: text('source').$type<'declared' | 'detected'>().notNull(),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('models_provider_model_uq').on(t.providerId, t.modelId),
    unique('models_ws_id_uq').on(t.workspaceId, t.id),
    foreignKey({
      name: 'models_provider_fk',
      columns: [t.workspaceId, t.providerId],
      foreignColumns: [providers.workspaceId, providers.id],
    }).onDelete('cascade'),
    check('models_source_ck', sql`${t.source} in ('declared','detected')`),
  ],
);

// ───────────────────────────── agents ─────────────────────────────

export const agents = pgTable(
  'agents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    status: text('status').$type<'active' | 'archived'>().notNull().default('active'),
    draftConfig: jsonb('draft_config').$type<AgentConfig>().notNull(),
    /** Control de concurrencia optimista del borrador. */
    draftRevision: integer('draft_revision').notNull().default(1),
    publishedVersionId: uuid('published_version_id'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
    archivedAt: ts('archived_at'),
  },
  (t) => [
    unique('agents_ws_id_uq').on(t.workspaceId, t.id),
    unique('agents_ws_slug_uq').on(t.workspaceId, t.slug),
    index('agents_ws_updated_idx').on(t.workspaceId, t.updatedAt),
    check('agents_status_ck', sql`${t.status} in ('active','archived')`),
  ],
);

export const agentVersions = pgTable(
  'agent_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id').notNull(),
    agentId: uuid('agent_id').notNull(),
    version: integer('version').notNull(),
    config: jsonb('config').$type<AgentConfig>().notNull(),
    configSha256: text('config_sha256').notNull(),
    note: text('note'),
    publishedBy: uuid('published_by').references(() => users.id, { onDelete: 'set null' }),
    publishedAt: ts('published_at').notNull().defaultNow(),
  },
  (t) => [
    unique('agent_versions_agent_version_uq').on(t.agentId, t.version),
    unique('agent_versions_ws_id_uq').on(t.workspaceId, t.id),
    unique('agent_versions_ws_agent_id_uq').on(t.workspaceId, t.agentId, t.id),
    foreignKey({
      name: 'agent_versions_agent_fk',
      columns: [t.workspaceId, t.agentId],
      foreignColumns: [agents.workspaceId, agents.id],
    }).onDelete('cascade'),
  ],
);

// ───────────────────────────── conversations ─────────────────────────────

export const conversations = pgTable(
  'conversations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id').notNull(),
    agentId: uuid('agent_id').notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    status: text('status').$type<'active' | 'archived'>().notNull().default('active'),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
    lastMessageAt: ts('last_message_at'),
  },
  (t) => [
    unique('conversations_ws_id_uq').on(t.workspaceId, t.id),
    foreignKey({
      name: 'conversations_agent_fk',
      columns: [t.workspaceId, t.agentId],
      foreignColumns: [agents.workspaceId, agents.id],
    }).onDelete('cascade'),
    index('conversations_owner_idx').on(t.workspaceId, t.createdBy, t.updatedAt),
    check('conversations_status_ck', sql`${t.status} in ('active','archived')`),
  ],
);

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Orden total estable para paginación por cursor. */
    seq: bigint('seq', { mode: 'number' }).generatedAlwaysAsIdentity(),
    workspaceId: uuid('workspace_id').notNull(),
    conversationId: uuid('conversation_id').notNull(),
    role: text('role').$type<'user' | 'assistant'>().notNull(),
    content: text('content').notNull(),
    status: text('status').$type<'complete' | 'partial' | 'error'>().notNull().default('complete'),
    runId: uuid('run_id'),
    clientMessageId: uuid('client_message_id'),
    agentVersionId: uuid('agent_version_id'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    unique('messages_ws_id_uq').on(t.workspaceId, t.id),
    unique('messages_conv_client_uq').on(t.conversationId, t.clientMessageId),
    foreignKey({
      name: 'messages_conversation_fk',
      columns: [t.workspaceId, t.conversationId],
      foreignColumns: [conversations.workspaceId, conversations.id],
    }).onDelete('cascade'),
    index('messages_conv_seq_idx').on(t.conversationId, t.seq),
    check('messages_role_ck', sql`${t.role} in ('user','assistant')`),
    check('messages_status_ck', sql`${t.status} in ('complete','partial','error')`),
  ],
);

// ───────────────────────────── execution ─────────────────────────────

export const runs = pgTable(
  'runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id').notNull(),
    conversationId: uuid('conversation_id').notNull(),
    agentId: uuid('agent_id').notNull(),
    agentVersionId: uuid('agent_version_id').notNull(),
    userMessageId: uuid('user_message_id').notNull(),
    providerId: uuid('provider_id'),
    model: text('model'),
    /** Snapshot de la config publicada usada en esta ejecución (reproducibilidad). */
    configSnapshot: jsonb('config_snapshot').$type<AgentConfig>().notNull(),
    status: text('status').$type<RunStatus>().notNull().default('queued'),
    errorCode: text('error_code').$type<RunErrorCode>(),
    errorMessage: text('error_message'),
    timeoutMs: integer('timeout_ms').notNull(),
    cancelRequestedAt: ts('cancel_requested_at'),
    workerId: text('worker_id'),
    heartbeatAt: ts('heartbeat_at'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    startedAt: ts('started_at'),
    finishedAt: ts('finished_at'),
  },
  (t) => [
    unique('runs_ws_id_uq').on(t.workspaceId, t.id),
    foreignKey({
      name: 'runs_conversation_fk',
      columns: [t.workspaceId, t.conversationId],
      foreignColumns: [conversations.workspaceId, conversations.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'runs_agent_version_fk',
      columns: [t.workspaceId, t.agentId, t.agentVersionId],
      foreignColumns: [agentVersions.workspaceId, agentVersions.agentId, agentVersions.id],
    }),
    foreignKey({
      name: 'runs_user_message_fk',
      columns: [t.workspaceId, t.userMessageId],
      foreignColumns: [messages.workspaceId, messages.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'runs_provider_fk',
      columns: [t.workspaceId, t.providerId],
      foreignColumns: [providers.workspaceId, providers.id],
    }),
    index('runs_ws_created_idx').on(t.workspaceId, t.createdAt),
    index('runs_active_idx')
      .on(t.status, t.heartbeatAt)
      .where(sql`${t.status} in ('queued','running')`),
    check(
      'runs_status_ck',
      sql`${t.status} in ('queued','running','succeeded','failed','cancelled','timed_out')`,
    ),
  ],
);

export const runEvents = pgTable(
  'run_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    runId: uuid('run_id').notNull(),
    seq: integer('seq').notNull(),
    type: text('type').$type<RunEventType>().notNull(),
    data: jsonb('data').$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('run_events_run_seq_uq').on(t.runId, t.seq),
    foreignKey({
      name: 'run_events_run_fk',
      columns: [t.workspaceId, t.runId],
      foreignColumns: [runs.workspaceId, runs.id],
    }).onDelete('cascade'),
  ],
);

export const usageEvents = pgTable(
  'usage_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id').notNull(),
    runId: uuid('run_id').notNull(),
    agentId: uuid('agent_id').notNull(),
    providerId: uuid('provider_id'),
    model: text('model'),
    inputTokens: integer('input_tokens').notNull(),
    outputTokens: integer('output_tokens').notNull(),
    tokenSource: text('token_source').$type<'provider' | 'estimated'>().notNull(),
    latencyMs: integer('latency_ms').notNull(),
    timeToFirstTokenMs: integer('time_to_first_token_ms'),
    costUsd: numeric('cost_usd', { precision: 14, scale: 6, mode: 'number' }),
    pricingSnapshot: jsonb('pricing_snapshot').$type<ModelPricing | null>(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('usage_events_run_uq').on(t.runId),
    foreignKey({
      name: 'usage_events_run_fk',
      columns: [t.workspaceId, t.runId],
      foreignColumns: [runs.workspaceId, runs.id],
    }).onDelete('cascade'),
    index('usage_events_ws_created_idx').on(t.workspaceId, t.createdAt),
    check('usage_events_source_ck', sql`${t.tokenSource} in ('provider','estimated')`),
  ],
);

// ───────────────────────────── audit / limits ─────────────────────────────

export const auditEvents = pgTable(
  'audit_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    /** Metadatos ya redactados: nunca secretos ni contenido de mensajes. */
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    ip: text('ip'),
    requestId: text('request_id'),
    createdAt: createdAt(),
  },
  (t) => [index('audit_events_ws_created_idx').on(t.workspaceId, t.createdAt)],
);

export const workspaceLimits = pgTable('workspace_limits', {
  workspaceId: uuid('workspace_id')
    .primaryKey()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  maxRunsPerDay: integer('max_runs_per_day').notNull().default(500),
  maxTokensPerDay: integer('max_tokens_per_day').notNull().default(2_000_000),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});
