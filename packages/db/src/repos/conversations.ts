import { and, desc, eq, lt } from 'drizzle-orm';
import type { AgentConfig } from '@lisa/domain';
import type { Database, DbOrTx } from '../client';
import { agents, conversations, messages, runEvents, runs } from '../schema';

export type ConversationRow = typeof conversations.$inferSelect;
export type MessageRow = typeof messages.$inferSelect;

/**
 * Las conversaciones son privadas de quien las crea (Fase 1): todas las consultas
 * filtran por workspace Y por propietario.
 */
export async function listConversations(
  db: DbOrTx,
  input: { workspaceId: string; userId: string; agentId?: string; limit: number },
) {
  const conds = [
    eq(conversations.workspaceId, input.workspaceId),
    eq(conversations.createdBy, input.userId),
    eq(conversations.status, 'active'),
  ];
  if (input.agentId) conds.push(eq(conversations.agentId, input.agentId));
  return db
    .select({ conversation: conversations, agentName: agents.name })
    .from(conversations)
    .innerJoin(
      agents,
      and(eq(agents.workspaceId, conversations.workspaceId), eq(agents.id, conversations.agentId)),
    )
    .where(and(...conds))
    .orderBy(desc(conversations.updatedAt))
    .limit(input.limit);
}

export async function getConversation(
  db: DbOrTx,
  workspaceId: string,
  userId: string,
  conversationId: string,
) {
  const rows = await db
    .select()
    .from(conversations)
    .where(
      and(
        eq(conversations.workspaceId, workspaceId),
        eq(conversations.id, conversationId),
        eq(conversations.createdBy, userId),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function createConversation(
  db: DbOrTx,
  input: { workspaceId: string; agentId: string; userId: string; title: string },
) {
  const [row] = await db
    .insert(conversations)
    .values({
      workspaceId: input.workspaceId,
      agentId: input.agentId,
      createdBy: input.userId,
      title: input.title,
    })
    .returning();
  return row!;
}

export async function archiveConversation(
  db: DbOrTx,
  workspaceId: string,
  userId: string,
  conversationId: string,
) {
  const rows = await db
    .update(conversations)
    .set({ status: 'archived', updatedAt: new Date() })
    .where(
      and(
        eq(conversations.workspaceId, workspaceId),
        eq(conversations.id, conversationId),
        eq(conversations.createdBy, userId),
      ),
    )
    .returning({ id: conversations.id });
  return rows.length > 0;
}

/** Página de mensajes, del más reciente hacia atrás (`beforeSeq`), devuelta en orden cronológico. */
export async function listMessages(
  db: DbOrTx,
  input: { workspaceId: string; conversationId: string; beforeSeq?: number; limit: number },
) {
  const conds = [
    eq(messages.workspaceId, input.workspaceId),
    eq(messages.conversationId, input.conversationId),
  ];
  if (input.beforeSeq !== undefined) conds.push(lt(messages.seq, input.beforeSeq));
  const rows = await db
    .select()
    .from(messages)
    .where(and(...conds))
    .orderBy(desc(messages.seq))
    .limit(input.limit + 1);
  const hasMore = rows.length > input.limit;
  const page = rows.slice(0, input.limit).reverse();
  return { items: page, nextBeforeSeq: hasMore ? (page[0]?.seq ?? null) : null };
}

/** Mensajes recientes para el context builder (cronológico), excluye el actual. */
export async function recentMessagesForContext(
  db: DbOrTx,
  input: { workspaceId: string; conversationId: string; uptoSeq: number; limit: number },
) {
  if (input.limit <= 0) return [];
  const rows = await db
    .select({ role: messages.role, content: messages.content, status: messages.status })
    .from(messages)
    .where(
      and(
        eq(messages.workspaceId, input.workspaceId),
        eq(messages.conversationId, input.conversationId),
        lt(messages.seq, input.uptoSeq),
      ),
    )
    .orderBy(desc(messages.seq))
    .limit(input.limit);
  return rows.reverse();
}

/**
 * Inserta el mensaje del usuario y crea el run en una sola transacción.
 * Idempotente por (conversation_id, client_message_id): repetir el POST devuelve
 * el mismo mensaje y run sin duplicarlos.
 */
export async function submitUserMessage(
  db: Database,
  input: {
    workspaceId: string;
    conversationId: string;
    agentId: string;
    agentVersionId: string;
    config: AgentConfig;
    userId: string;
    content: string;
    clientMessageId: string;
    timeoutMs: number;
  },
): Promise<{ message: MessageRow; runId: string; created: boolean }> {
  return db.transaction(async (tx) => {
    const existing = await tx
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, input.conversationId),
          eq(messages.clientMessageId, input.clientMessageId),
        ),
      )
      .limit(1);
    if (existing[0]?.runId) {
      return { message: existing[0], runId: existing[0].runId, created: false };
    }

    const [message] = await tx
      .insert(messages)
      .values({
        workspaceId: input.workspaceId,
        conversationId: input.conversationId,
        role: 'user',
        content: input.content,
        clientMessageId: input.clientMessageId,
        createdBy: input.userId,
      })
      .returning();

    const [run] = await tx
      .insert(runs)
      .values({
        workspaceId: input.workspaceId,
        conversationId: input.conversationId,
        agentId: input.agentId,
        agentVersionId: input.agentVersionId,
        userMessageId: message!.id,
        providerId: input.config.model.providerId,
        model: input.config.model.model,
        configSnapshot: input.config,
        timeoutMs: input.timeoutMs,
        createdBy: input.userId,
      })
      .returning({ id: runs.id });

    const [linked] = await tx
      .update(messages)
      .set({ runId: run!.id })
      .where(eq(messages.id, message!.id))
      .returning();

    await tx.insert(runEvents).values({
      workspaceId: input.workspaceId,
      runId: run!.id,
      seq: 1,
      type: 'run.status',
      data: { status: 'queued' },
    });

    await tx
      .update(conversations)
      .set({ updatedAt: new Date(), lastMessageAt: new Date() })
      .where(eq(conversations.id, input.conversationId));

    return { message: linked!, runId: run!.id, created: true };
  });
}

export async function insertAssistantMessage(
  db: DbOrTx,
  input: {
    workspaceId: string;
    conversationId: string;
    runId: string;
    agentVersionId: string;
    content: string;
    status: 'complete' | 'partial' | 'error';
  },
) {
  const [row] = await db
    .insert(messages)
    .values({
      workspaceId: input.workspaceId,
      conversationId: input.conversationId,
      role: 'assistant',
      content: input.content,
      status: input.status,
      runId: input.runId,
      agentVersionId: input.agentVersionId,
    })
    .returning();
  await db
    .update(conversations)
    .set({ updatedAt: new Date(), lastMessageAt: new Date() })
    .where(
      and(
        eq(conversations.workspaceId, input.workspaceId),
        eq(conversations.id, input.conversationId),
      ),
    );
  return row!;
}

export async function getMessageSeq(db: DbOrTx, workspaceId: string, messageId: string) {
  const rows = await db
    .select({ seq: messages.seq })
    .from(messages)
    .where(and(eq(messages.workspaceId, workspaceId), eq(messages.id, messageId)))
    .limit(1);
  return rows[0]?.seq ?? null;
}
