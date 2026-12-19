import { z } from 'zod';
import {
  AgentConfigSchema,
  AgentSlug,
  PERMISSIONS,
  ROLES,
  RUN_ERROR_CODES,
  RUN_EVENT_TYPES,
  RUN_STATUSES,
} from '@lisa/domain';

/**
 * Contratos de la API REST /v1. Los DTOs son distintos de las filas ORM: nunca
 * exponen hashes, ciphertext ni campos internos.
 */

const Id = z.string().uuid();
const IsoDate = z.string().datetime({ offset: true });

// ───────────── errores ─────────────

export const ERROR_CODES = [
  'bad_request',
  'validation_failed',
  'unauthenticated',
  'forbidden',
  'csrf_rejected',
  'not_found',
  'conflict',
  'revision_conflict',
  'rate_limited',
  'budget_exceeded',
  'agent_not_published',
  'provider_unavailable',
  'internal',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const ErrorResponse = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string(),
    requestId: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ErrorResponse = z.infer<typeof ErrorResponse>;

// ───────────── auth / sesión ─────────────

export const LoginBody = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(256),
});

export const WorkspaceRef = z.object({
  id: Id,
  slug: z.string(),
  name: z.string(),
  role: z.enum(ROLES),
});

export const MeResponse = z.object({
  user: z.object({ id: Id, email: z.string(), displayName: z.string() }),
  workspace: WorkspaceRef.nullable(),
  permissions: z.array(z.enum(PERMISSIONS)),
  workspaces: z.array(WorkspaceRef),
  mockProviderEnabled: z.boolean(),
  timezone: z.string(),
});
export type MeResponse = z.infer<typeof MeResponse>;

export const SwitchWorkspaceBody = z.object({ workspaceId: Id });

// ───────────── agentes ─────────────

export const PublishedRef = z.object({
  versionId: Id,
  version: z.number().int(),
  publishedAt: IsoDate,
  configSha256: z.string(),
});

export const AgentSummary = z.object({
  id: Id,
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  status: z.enum(['active', 'archived']),
  initials: z.string(),
  published: PublishedRef.nullable(),
  hasUnpublishedChanges: z.boolean(),
  updatedAt: IsoDate,
});
export type AgentSummary = z.infer<typeof AgentSummary>;

export const AgentDetail = AgentSummary.extend({
  draftConfig: AgentConfigSchema,
  draftRevision: z.number().int(),
  publishBlockers: z.array(z.string()),
  createdAt: IsoDate,
});
export type AgentDetail = z.infer<typeof AgentDetail>;

export const CreateAgentBody = z.object({
  slug: AgentSlug,
  name: z.string().trim().min(1).max(80),
  templateKey: z.string().max(40).optional(),
});

export const UpdateAgentBody = z.object({
  revision: z.number().int().min(1),
  config: AgentConfigSchema,
});

export const PublishAgentBody = z.object({
  revision: z.number().int().min(1),
  note: z.string().trim().max(500).optional(),
});

export const PublishAgentResponse = z.object({
  agent: AgentDetail,
  version: z.object({ id: Id, version: z.number().int() }),
  created: z.boolean(),
});

export const AgentVersionSummary = z.object({
  id: Id,
  version: z.number().int(),
  configSha256: z.string(),
  note: z.string().nullable(),
  publishedAt: IsoDate,
  isActive: z.boolean(),
});

export const AgentVersionDetail = AgentVersionSummary.extend({ config: AgentConfigSchema });

export const AgentTemplateDTO = z.object({
  key: z.string(),
  label: z.string(),
  summary: z.string(),
});

// ───────────── proveedores / modelos ─────────────

export const PROVIDER_KINDS = ['mock', 'openai_compatible'] as const;

export const ProviderDTO = z.object({
  id: Id,
  kind: z.enum(PROVIDER_KINDS),
  name: z.string(),
  baseUrl: z.string().nullable(),
  enabled: z.boolean(),
  simulated: z.boolean(),
  /** Nunca incluye el secreto: solo si existe y cuándo se actualizó. */
  credential: z.object({ configured: z.boolean(), updatedAt: IsoDate.nullable() }),
  lastTest: z.object({ at: IsoDate, ok: z.boolean(), message: z.string().nullable() }).nullable(),
  createdAt: IsoDate,
});
export type ProviderDTO = z.infer<typeof ProviderDTO>;

export const CreateProviderBody = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('mock'), name: z.string().trim().min(1).max(80) }),
  z.object({
    kind: z.literal('openai_compatible'),
    name: z.string().trim().min(1).max(80),
    baseUrl: z.string().trim().url().max(500),
  }),
]);

export const UpdateProviderBody = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    baseUrl: z.string().trim().url().max(500).optional(),
    enabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Sin cambios');

export const SetCredentialBody = z.object({ apiKey: z.string().trim().min(1).max(4096) });

export const ModelCapabilitiesSchema = z.object({
  text: z.boolean(),
  vision: z.boolean(),
  audio: z.boolean(),
  structuredOutput: z.boolean(),
  toolCalling: z.boolean(),
  streaming: z.boolean(),
  embeddings: z.boolean(),
});

export const ModelPricingSchema = z.object({
  inputPerMTokUsd: z.number().min(0).max(10_000),
  outputPerMTokUsd: z.number().min(0).max(10_000),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  source: z.string().trim().min(1).max(300),
});

export const ModelDTO = z.object({
  id: Id,
  providerId: Id,
  modelId: z.string(),
  displayName: z.string(),
  capabilities: ModelCapabilitiesSchema,
  contextWindow: z.number().int().nullable(),
  maxOutputTokens: z.number().int().nullable(),
  pricing: ModelPricingSchema.nullable(),
  source: z.enum(['declared', 'detected']),
  enabled: z.boolean(),
});
export type ModelDTO = z.infer<typeof ModelDTO>;

export const UpsertModelBody = z.object({
  modelId: z.string().trim().min(1).max(200),
  displayName: z.string().trim().min(1).max(120),
  capabilities: ModelCapabilitiesSchema,
  contextWindow: z.number().int().min(1).max(10_000_000).nullable(),
  maxOutputTokens: z.number().int().min(1).max(1_000_000).nullable(),
  pricing: ModelPricingSchema.nullable(),
  enabled: z.boolean().default(true),
});

export const ProviderTestResponse = z.object({
  ok: z.boolean(),
  message: z.string(),
  detectedModels: z.array(z.string()),
  latencyMs: z.number().int(),
});

// ───────────── conversaciones / mensajes ─────────────

export const ConversationDTO = z.object({
  id: Id,
  agentId: Id,
  agentName: z.string(),
  title: z.string(),
  createdAt: IsoDate,
  updatedAt: IsoDate,
  lastMessageAt: IsoDate.nullable(),
});
export type ConversationDTO = z.infer<typeof ConversationDTO>;

export const CreateConversationBody = z.object({
  agentId: Id,
  title: z.string().trim().min(1).max(120).optional(),
});

export const MessageDTO = z.object({
  id: Id,
  seq: z.number().int(),
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  status: z.enum(['complete', 'partial', 'error']),
  runId: Id.nullable(),
  createdAt: IsoDate,
});
export type MessageDTO = z.infer<typeof MessageDTO>;

export const MessagePage = z.object({
  items: z.array(MessageDTO),
  nextBeforeSeq: z.number().int().nullable(),
});

export const PostMessageBody = z.object({
  content: z.string().trim().min(1).max(32_000),
  /** Generado por el cliente: reintentar con el mismo id no duplica el mensaje. */
  clientMessageId: Id,
});

export const PostMessageResponse = z.object({
  message: MessageDTO,
  runId: Id,
  created: z.boolean(),
});

// ───────────── runs ─────────────

export const RunDTO = z.object({
  id: Id,
  conversationId: Id,
  agentId: Id,
  agentName: z.string().optional(),
  agentVersionId: Id,
  providerId: Id.nullable(),
  model: z.string().nullable(),
  status: z.enum(RUN_STATUSES),
  errorCode: z.enum(RUN_ERROR_CODES).nullable(),
  errorMessage: z.string().nullable(),
  cancelRequested: z.boolean(),
  createdAt: IsoDate,
  startedAt: IsoDate.nullable(),
  finishedAt: IsoDate.nullable(),
  usage: z
    .object({
      inputTokens: z.number().int(),
      outputTokens: z.number().int(),
      tokenSource: z.enum(['provider', 'estimated']),
      latencyMs: z.number().int(),
      costUsd: z.number().nullable(),
    })
    .nullable(),
});
export type RunDTO = z.infer<typeof RunDTO>;

export const RunEventDTO = z.object({
  seq: z.number().int(),
  type: z.enum(RUN_EVENT_TYPES),
  data: z.record(z.string(), z.unknown()),
  createdAt: IsoDate,
});
export type RunEventDTO = z.infer<typeof RunEventDTO>;

// ───────────── uso / auditoría ─────────────

export const USAGE_PERIODS = ['24h', '7d', '30d'] as const;

export const UsageSummaryDTO = z.object({
  period: z.enum(USAGE_PERIODS),
  since: IsoDate,
  runsByStatus: z.record(z.string(), z.number().int()),
  totals: z.object({
    inputTokens: z.number().int(),
    outputTokens: z.number().int(),
    estimatedTokenRuns: z.number().int(),
    measuredRuns: z.number().int(),
    costUsd: z.number().nullable(),
    runsWithoutPricing: z.number().int(),
    p50LatencyMs: z.number().nullable(),
    p95LatencyMs: z.number().nullable(),
  }),
  byAgent: z.array(
    z.object({
      agentId: Id,
      agentName: z.string(),
      runs: z.number().int(),
      tokens: z.number().int(),
      costUsd: z.number().nullable(),
    }),
  ),
  byModel: z.array(
    z.object({
      providerId: Id.nullable(),
      model: z.string().nullable(),
      runs: z.number().int(),
      tokens: z.number().int(),
      costUsd: z.number().nullable(),
    }),
  ),
  errorsByCode: z.record(z.string(), z.number().int()),
  limits: z.object({
    maxRunsPerDay: z.number().int(),
    maxTokensPerDay: z.number().int(),
    runsToday: z.number().int(),
    tokensToday: z.number().int(),
  }),
});
export type UsageSummaryDTO = z.infer<typeof UsageSummaryDTO>;

export const AuditEventDTO = z.object({
  id: z.number().int(),
  action: z.string(),
  actorUserId: Id.nullable(),
  targetType: z.string().nullable(),
  targetId: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()),
  createdAt: IsoDate,
});

export const HealthResponse = z.object({
  status: z.enum(['ok', 'degraded']),
  version: z.string(),
  checks: z.record(z.string(), z.enum(['ok', 'fail'])).optional(),
});
