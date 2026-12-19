import type {
  AgentDetail,
  AgentSummary,
  ConversationDTO,
  MessageDTO,
  ModelDTO,
  ProviderDTO,
  RunDTO,
} from '@lisa/contracts';
import type { agentsRepo, conversationsRepo, providersRepo, runsRepo } from '@lisa/db';
import { configHash } from '@lisa/db';
import { publishBlockers } from '@lisa/domain';

type AgentRow = agentsRepo.AgentRow;

const iso = (d: Date) => d.toISOString();
const isoOrNull = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function toAgentSummary(
  agent: AgentRow,
  published: { versionId: string; version: number; publishedAt: Date; configSha256: string } | null,
): AgentSummary {
  return {
    id: agent.id,
    slug: agent.slug,
    name: agent.name,
    description: agent.draftConfig.profile.description,
    status: agent.status,
    initials: agent.draftConfig.appearance.initials,
    published: published
      ? {
          versionId: published.versionId,
          version: published.version,
          publishedAt: iso(published.publishedAt),
          configSha256: published.configSha256,
        }
      : null,
    hasUnpublishedChanges: published
      ? configHash(agent.draftConfig) !== published.configSha256
      : true,
    updatedAt: iso(agent.updatedAt),
  };
}

export function toAgentDetail(
  agent: AgentRow,
  published: Parameters<typeof toAgentSummary>[1],
): AgentDetail {
  return {
    ...toAgentSummary(agent, published),
    draftConfig: agent.draftConfig,
    draftRevision: agent.draftRevision,
    publishBlockers: publishBlockers(agent.draftConfig),
    createdAt: iso(agent.createdAt),
  };
}

export function toProviderDTO(
  row: providersRepo.ProviderRow,
  credentialUpdatedAt: Date | null,
): ProviderDTO {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    baseUrl: row.baseUrl,
    enabled: row.enabled,
    simulated: row.kind === 'mock',
    credential: {
      configured: Boolean(credentialUpdatedAt),
      updatedAt: isoOrNull(credentialUpdatedAt),
    },
    lastTest:
      row.lastTestAt && row.lastTestOk !== null
        ? { at: iso(row.lastTestAt), ok: row.lastTestOk, message: row.lastTestMessage }
        : null,
    createdAt: iso(row.createdAt),
  };
}

export function toModelDTO(row: providersRepo.ModelRow): ModelDTO {
  return {
    id: row.id,
    providerId: row.providerId,
    modelId: row.modelId,
    displayName: row.displayName,
    capabilities: row.capabilities,
    contextWindow: row.contextWindow,
    maxOutputTokens: row.maxOutputTokens,
    pricing: row.pricing ?? null,
    source: row.source,
    enabled: row.enabled,
  };
}

export function toConversationDTO(
  row: conversationsRepo.ConversationRow,
  agentName: string,
): ConversationDTO {
  return {
    id: row.id,
    agentId: row.agentId,
    agentName,
    title: row.title,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    lastMessageAt: isoOrNull(row.lastMessageAt),
  };
}

export function toMessageDTO(row: conversationsRepo.MessageRow): MessageDTO {
  return {
    id: row.id,
    seq: row.seq,
    role: row.role,
    content: row.content,
    status: row.status,
    runId: row.runId,
    createdAt: iso(row.createdAt),
  };
}

export function toRunDTO(
  run: runsRepo.RunRow,
  extra: {
    agentName?: string;
    usage?: {
      inputTokens: number | null;
      outputTokens: number | null;
      tokenSource: 'provider' | 'estimated' | null;
      latencyMs: number | null;
      costUsd: number | null;
    } | null;
  } = {},
): RunDTO {
  const u = extra.usage;
  return {
    id: run.id,
    conversationId: run.conversationId,
    agentId: run.agentId,
    ...(extra.agentName !== undefined ? { agentName: extra.agentName } : {}),
    agentVersionId: run.agentVersionId,
    providerId: run.providerId,
    model: run.model,
    status: run.status,
    errorCode: run.errorCode,
    errorMessage: run.errorMessage,
    cancelRequested: Boolean(run.cancelRequestedAt),
    createdAt: iso(run.createdAt),
    startedAt: isoOrNull(run.startedAt),
    finishedAt: isoOrNull(run.finishedAt),
    usage:
      u &&
      u.inputTokens !== null &&
      u.outputTokens !== null &&
      u.tokenSource &&
      u.latencyMs !== null
        ? {
            inputTokens: u.inputTokens,
            outputTokens: u.outputTokens,
            tokenSource: u.tokenSource,
            latencyMs: u.latencyMs,
            costUsd: u.costUsd,
          }
        : null,
  };
}
