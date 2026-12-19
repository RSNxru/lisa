'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AgentDetail,
  AgentSummary,
  ConversationDTO,
  MeResponse,
  MessageDTO,
  ModelDTO,
  ProviderDTO,
  RunDTO,
  UsageSummaryDTO,
} from '@lisa/contracts';
import type { AgentConfig } from '@lisa/domain';
import { ApiError, del, get, patch, post, put } from './api';

export const qk = {
  me: ['me'] as const,
  agents: (archived = false) => ['agents', { archived }] as const,
  agent: (id: string) => ['agent', id] as const,
  versions: (id: string) => ['agent', id, 'versions'] as const,
  prompt: (id: string, source: string) => ['agent', id, 'prompt', source] as const,
  templates: ['templates'] as const,
  providers: ['providers'] as const,
  models: ['models'] as const,
  conversations: (agentId?: string) => ['conversations', agentId ?? 'all'] as const,
  messages: (id: string) => ['messages', id] as const,
  runs: (filter: string) => ['runs', filter] as const,
  usage: (period: string) => ['usage', period] as const,
  audit: ['audit'] as const,
};

export function useMe() {
  return useQuery({
    queryKey: qk.me,
    queryFn: () => get<MeResponse>('/v1/auth/me'),
    retry: (count, err) => !(err instanceof ApiError && err.status === 401) && count < 2,
    staleTime: 60_000,
  });
}

export function useAgents(includeArchived = false) {
  return useQuery({
    queryKey: qk.agents(includeArchived),
    queryFn: () =>
      get<{ items: AgentSummary[] }>(
        `/v1/agents${includeArchived ? '?includeArchived=true' : ''}`,
      ).then((r) => r.items),
  });
}

export function useAgent(id: string) {
  return useQuery({ queryKey: qk.agent(id), queryFn: () => get<AgentDetail>(`/v1/agents/${id}`) });
}

export function useTemplates() {
  return useQuery({
    queryKey: qk.templates,
    queryFn: () =>
      get<{ items: Array<{ key: string; label: string; summary: string }> }>(
        '/v1/agents/templates',
      ).then((r) => r.items),
    staleTime: Infinity,
  });
}

export interface VersionSummary {
  id: string;
  version: number;
  configSha256: string;
  note: string | null;
  publishedAt: string;
  isActive: boolean;
}

export function useVersions(id: string) {
  return useQuery({
    queryKey: qk.versions(id),
    queryFn: () =>
      get<{ items: VersionSummary[] }>(`/v1/agents/${id}/versions`).then((r) => r.items),
  });
}

export function useSystemPrompt(id: string, source: 'draft' | 'published', enabled: boolean) {
  return useQuery({
    queryKey: qk.prompt(id, source),
    queryFn: () =>
      get<{ systemPrompt: string }>(`/v1/agents/${id}/system-prompt?source=${source}`).then(
        (r) => r.systemPrompt,
      ),
    enabled,
  });
}

export function useProviders() {
  return useQuery({
    queryKey: qk.providers,
    queryFn: () => get<{ items: ProviderDTO[] }>('/v1/providers').then((r) => r.items),
  });
}

export function useModels() {
  return useQuery({
    queryKey: qk.models,
    queryFn: () => get<{ items: ModelDTO[] }>('/v1/models').then((r) => r.items),
  });
}

export function useConversations(agentId?: string) {
  return useQuery({
    queryKey: qk.conversations(agentId),
    queryFn: () =>
      get<{ items: ConversationDTO[] }>(
        `/v1/conversations${agentId ? `?agentId=${agentId}` : ''}`,
      ).then((r) => r.items),
  });
}

export function useMessages(conversationId: string | null) {
  return useQuery({
    queryKey: qk.messages(conversationId ?? 'none'),
    queryFn: () =>
      get<{ items: MessageDTO[]; nextBeforeSeq: number | null }>(
        `/v1/conversations/${conversationId}/messages?limit=100`,
      ),
    enabled: Boolean(conversationId),
  });
}

export function useRuns(filter: { status?: string; limit?: number } = {}) {
  const qs = new URLSearchParams();
  if (filter.status) qs.set('status', filter.status);
  qs.set('limit', String(filter.limit ?? 30));
  return useQuery({
    queryKey: qk.runs(qs.toString()),
    queryFn: () => get<{ items: RunDTO[] }>(`/v1/runs?${qs}`).then((r) => r.items),
    refetchInterval: 10_000,
  });
}

export function useUsage(period: '24h' | '7d' | '30d', enabled = true) {
  return useQuery({
    queryKey: qk.usage(period),
    queryFn: () => get<UsageSummaryDTO>(`/v1/usage?period=${period}`),
    enabled,
    refetchInterval: 30_000,
  });
}

export interface AuditItem {
  id: number;
  action: string;
  actorUserId: string | null;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export function useAudit(enabled: boolean) {
  return useQuery({
    queryKey: qk.audit,
    queryFn: () => get<{ items: AuditItem[] }>('/v1/audit?limit=100').then((r) => r.items),
    enabled,
  });
}

// ───────────── mutaciones ─────────────

export function useSaveDraft(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { revision: number; config: AgentConfig }) =>
      patch<AgentDetail>(`/v1/agents/${id}`, v),
    onSuccess: (data) => {
      qc.setQueryData(qk.agent(id), data);
      void qc.invalidateQueries({ queryKey: ['agents'] });
      void qc.invalidateQueries({ queryKey: qk.prompt(id, 'draft') });
    },
  });
}

export function usePublish(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { revision: number; note?: string }) =>
      post<{ agent: AgentDetail; version: { id: string; version: number }; created: boolean }>(
        `/v1/agents/${id}/publish`,
        v,
      ),
    onSuccess: (data) => {
      qc.setQueryData(qk.agent(id), data.agent);
      void qc.invalidateQueries({ queryKey: ['agents'] });
      void qc.invalidateQueries({ queryKey: qk.versions(id) });
      void qc.invalidateQueries({ queryKey: qk.prompt(id, 'published') });
    },
  });
}

export function useInvalidate() {
  const qc = useQueryClient();
  return (key: readonly unknown[]) => qc.invalidateQueries({ queryKey: key });
}

export { del, get, patch, post, put };

/**
 * Indica si la versión publicada de un agente usa un proveedor simulado (mock).
 * Se deriva de la configuración publicada real, no del borrador.
 */
export function usePublishedSimulated(agentId: string | null | undefined): boolean {
  const agent = useQuery({
    queryKey: qk.agent(agentId ?? 'none'),
    queryFn: () => get<AgentDetail>(`/v1/agents/${agentId}`),
    enabled: Boolean(agentId),
  });
  const versionId = agent.data?.published?.versionId;
  const version = useQuery({
    queryKey: ['agent', agentId, 'version', versionId],
    queryFn: () => get<{ config: AgentConfig }>(`/v1/agents/${agentId}/versions/${versionId}`),
    enabled: Boolean(agentId && versionId),
    staleTime: Infinity, // las versiones publicadas son inmutables
  });
  const providers = useProviders();
  const providerId = version.data?.config.model.providerId;
  return Boolean(providerId && providers.data?.find((p) => p.id === providerId)?.simulated);
}
