import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { busNames } from '@lisa/config';
import type { LisaEnv } from '@lisa/config';
import type { Database } from '@lisa/db';
import { conversationsRepo, providersRepo, runsRepo } from '@lisa/db';
import type { RunErrorCode, RunEventType } from '@lisa/domain';
import { estimateCostUsd, estimateTokens } from '@lisa/domain';
import type { LlmProvider } from '@lisa/providers';
import { ProviderUnavailableError, createProvider } from '@lisa/providers';
import { buildContext, executeModelCall } from '@lisa/runtime';
import type { SecretBox } from '@lisa/security';

export interface WorkerDeps {
  env: LisaEnv;
  db: Database;
  redis: Redis;
  secretBox: SecretBox;
  workerId: string;
  log: Logger;
  /** Controladores de cancelación de los runs activos en este proceso. */
  active: Map<string, AbortController>;
  /** Para tests: sustituir la creación del adaptador. */
  providerFactory?: (input: {
    kind: 'mock' | 'openai_compatible';
    baseUrl: string | null;
    apiKey: string | null;
  }) => LlmProvider;
  heartbeatMs?: number;
}

/**
 * Ejecuta un run de principio a fin. Idempotente frente a jobs duplicados: el
 * claim atómico (queued → running) garantiza una sola ejecución.
 */
export async function processRun(deps: WorkerDeps, runId: string): Promise<void> {
  const { db, log } = deps;
  const names = busNames(deps.env.LISA_REDIS_PREFIX);

  const claimed = await runsRepo.claimRun(db, runId, deps.workerId);
  if (!claimed) {
    log.debug({ runId }, 'run no reclamable (ya procesado o cancelado)');
    return;
  }
  const run = claimed;
  const ws = run.workspaceId;

  const emit = async (type: RunEventType, data: Record<string, unknown>) => {
    const ev = await runsRepo.appendRunEvent(db, { workspaceId: ws, runId, type, data });
    const createdAt = ev.createdAt instanceof Date ? ev.createdAt : new Date(ev.createdAt);
    await deps.redis.publish(
      names.runChannel(runId),
      JSON.stringify({
        seq: ev.seq,
        type: ev.type,
        data: ev.data,
        createdAt: createdAt.toISOString(),
      }),
    );
  };

  const fail = async (code: RunErrorCode, message: string) => {
    const done = await runsRepo.finishRun(db, {
      runId,
      workerId: deps.workerId,
      status: 'failed',
      errorCode: code,
      errorMessage: message,
    });
    if (done)
      await emit('run.status', { status: 'failed', errorCode: code, errorMessage: message });
  };

  const controller = new AbortController();
  deps.active.set(runId, controller);
  const heartbeat = setInterval(() => {
    runsRepo
      .heartbeatRun(db, runId, deps.workerId)
      .then((hb) => {
        if (hb?.cancelRequestedAt) controller.abort();
      })
      .catch((err) => log.warn({ err, runId }, 'heartbeat falló'));
  }, deps.heartbeatMs ?? 5_000);

  try {
    await emit('run.status', { status: 'running' });
    // La cancelación pudo llegar antes de registrar el controlador.
    if (await runsRepo.isCancelRequested(db, runId)) controller.abort();

    const config = run.configSnapshot;
    const providerRow = run.providerId
      ? await providersRepo.getProvider(db, ws, run.providerId)
      : null;
    if (!providerRow || !providerRow.enabled || !run.model) {
      return await fail(
        'provider_not_configured',
        'El proveedor o modelo del agente no está disponible.',
      );
    }
    const modelRow = await providersRepo.findModel(db, ws, providerRow.id, run.model);

    let apiKey: string | null = null;
    const cred = await providersRepo.getCredentialCiphertext(db, ws, providerRow.id);
    if (cred)
      apiKey = deps.secretBox.decrypt(cred.ciphertext, { workspaceId: ws, credentialId: cred.id });

    let provider: LlmProvider;
    try {
      const input = { kind: providerRow.kind, baseUrl: providerRow.baseUrl, apiKey };
      provider = deps.providerFactory
        ? deps.providerFactory(input)
        : createProvider(input, {
            mockEnabled: deps.env.LISA_ENABLE_MOCK_PROVIDER,
            allowPrivateHosts: deps.env.LISA_ALLOW_PRIVATE_PROVIDER_HOSTS,
          });
    } catch (err) {
      const msg =
        err instanceof ProviderUnavailableError
          ? err.message
          : 'No se pudo inicializar el proveedor.';
      return await fail('provider_not_configured', msg);
    }
    apiKey = null;

    const userSeq = await conversationsRepo.getMessageSeq(db, ws, run.userMessageId);
    const userMsg = (
      await conversationsRepo.listMessages(db, {
        workspaceId: ws,
        conversationId: run.conversationId,
        beforeSeq: (userSeq ?? 0) + 1,
        limit: 1,
      })
    ).items[0];
    if (!userMsg || userMsg.id !== run.userMessageId) {
      return await fail('internal', 'No se encontró el mensaje del usuario.');
    }
    const history = await conversationsRepo.recentMessagesForContext(db, {
      workspaceId: ws,
      conversationId: run.conversationId,
      uptoSeq: userMsg.seq,
      limit: config.memory.shortTermMessages,
    });
    const ctx = buildContext({ config, history, userMessage: userMsg.content });

    const result = await executeModelCall({
      provider,
      request: {
        model: run.model,
        messages: ctx.messages,
        temperature: config.model.temperature,
        maxOutputTokens: config.model.maxOutputTokens,
      },
      cancelSignal: controller.signal,
      timeoutMs: run.timeoutMs,
      ports: { emit: (type, data) => emit(type, data), now: () => Date.now() },
    });

    // Mensaje del asistente: completo, o parcial si hubo texto antes de cortar.
    let messageId: string | null = null;
    if (result.text.length > 0) {
      const msg = await conversationsRepo.insertAssistantMessage(db, {
        workspaceId: ws,
        conversationId: run.conversationId,
        runId,
        agentVersionId: run.agentVersionId,
        content: result.text,
        status: result.status === 'succeeded' ? 'complete' : 'partial',
      });
      messageId = msg.id;
      await emit('message.completed', { messageId, status: msg.status, seq: msg.seq });
    }

    // Uso: real si el proveedor lo informó; si no, estimación explícita.
    const usage = result.usage
      ? { ...result.usage, source: 'provider' as const }
      : {
          inputTokens: ctx.estimatedInputTokens,
          outputTokens: estimateTokens(result.text),
          source: 'estimated' as const,
        };
    const pricing = modelRow?.pricing ?? null;
    const costUsd = estimateCostUsd(pricing, usage.inputTokens, usage.outputTokens);
    await runsRepo.insertUsage(db, {
      workspaceId: ws,
      runId,
      agentId: run.agentId,
      providerId: providerRow.id,
      model: run.model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      tokenSource: usage.source,
      latencyMs: result.latencyMs,
      timeToFirstTokenMs: result.timeToFirstTokenMs,
      costUsd,
      pricingSnapshot: pricing,
    });
    await emit('usage', {
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      source: usage.source,
      latencyMs: result.latencyMs,
      timeToFirstTokenMs: result.timeToFirstTokenMs,
      costUsd,
      simulated: provider.simulated,
      includedHistory: ctx.includedHistory,
      droppedHistory: ctx.droppedHistory,
    });

    const done = await runsRepo.finishRun(db, {
      runId,
      workerId: deps.workerId,
      status: result.status,
      errorCode: result.error?.code ?? null,
      errorMessage: result.error?.message ?? null,
    });
    if (done) {
      await emit('run.status', {
        status: result.status,
        ...(result.error
          ? { errorCode: result.error.code, errorMessage: result.error.message }
          : {}),
        messageId,
      });
    }
    log.info(
      {
        runId,
        status: result.status,
        latencyMs: result.latencyMs,
        tokens: usage,
        errorCode: result.error?.code,
      },
      'run finalizado',
    );
  } catch (err) {
    log.error({ err, runId }, 'error interno procesando run');
    await fail('internal', 'Error interno durante la ejecución.').catch((e) =>
      log.error({ err: e, runId }, 'no se pudo marcar el run como fallido'),
    );
  } finally {
    clearInterval(heartbeat);
    deps.active.delete(runId);
  }
}
