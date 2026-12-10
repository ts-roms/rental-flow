import { Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import type {
  AiConversationDetail,
  AiConversationSummary,
  AiFact,
  AiIntent,
  AiLink,
  AiMessageInfo,
} from '@rentflow/types';
import type { AiConversationQuery } from '@rentflow/validation';
import { TenantDb } from '../../../common/database/tenant-db.service.js';
import type { Principal } from '../../../common/http/request-context.js';
import { notFound } from '../../catalog/application/catalog.support.js';
import type { AiAnswer } from './ai-provider.js';

const TITLE_LENGTH = 60;

interface StoredData {
  facts?: AiFact[];
  links?: AiLink[];
  suggestions?: string[];
}

const MESSAGE = {
  id: true,
  role: true,
  content: true,
  intent: true,
  confidence: true,
  provider: true,
  data: true,
  createdAt: true,
} as const;

type MessageRow = {
  id: string;
  role: 'USER' | 'ASSISTANT';
  content: string;
  intent: string | null;
  confidence: { toFixed(digits: number): string } | null;
  provider: string | null;
  data: unknown;
  createdAt: Date;
};

export function messageInfo(
  row: MessageRow,
  feedback: 'HELPFUL' | 'NOT_HELPFUL' | null = null,
): AiMessageInfo {
  const data = (row.data ?? {}) as StoredData;
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    intent: row.intent as AiIntent | null,
    confidence: row.confidence?.toFixed(2) ?? null,
    provider: row.provider,
    facts: data.facts ?? [],
    links: data.links ?? [],
    suggestions: data.suggestions ?? [],
    feedback,
    createdAt: row.createdAt.toISOString(),
  };
}

const summary = (row: { id: string; title: string; updatedAt: Date }): AiConversationSummary => ({
  id: row.id,
  title: row.title,
  updatedAt: row.updatedAt.toISOString(),
});

/**
 * Conversations with the assistant. Each belongs to the person who started
 * it: nobody else, whatever their role, can list, read or delete it.
 */
@Injectable()
export class ConversationService {
  constructor(private readonly tenantDb: TenantDb) {}

  /** Stores a question and its answer, starting a conversation when none is given. */
  record(
    principal: Principal,
    conversationId: string | undefined,
    question: string,
    answer: AiAnswer,
    provider: string,
  ): Promise<{
    conversation: AiConversationSummary;
    question: AiMessageInfo;
    answer: AiMessageInfo;
  }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const conversation = conversationId
        ? await tx.aiConversation.findFirst({
            where: { tenantId, id: conversationId, userId: principal.userId },
            select: { id: true },
          })
        : await tx.aiConversation.create({
            data: {
              tenantId,
              userId: principal.userId,
              title:
                question.length > TITLE_LENGTH
                  ? `${question.slice(0, TITLE_LENGTH - 1).trimEnd()}…`
                  : question,
            },
            select: { id: true },
          });
      if (!conversation) throw notFound('conversation');
      const asked = await tx.aiMessage.create({
        data: { tenantId, conversationId: conversation.id, role: 'USER', content: question },
        select: MESSAGE,
      });
      const answered = await tx.aiMessage.create({
        data: {
          tenantId,
          conversationId: conversation.id,
          role: 'ASSISTANT',
          content: answer.text,
          intent: answer.intent,
          confidence: answer.confidence.toFixed(2),
          provider,
          data: {
            facts: answer.facts,
            links: answer.links,
            suggestions: answer.suggestions,
          } as unknown as Prisma.InputJsonValue,
        },
        select: MESSAGE,
      });
      const touched = await tx.aiConversation.update({
        where: { id: conversation.id },
        data: { updatedAt: new Date() },
        select: { id: true, title: true, updatedAt: true },
      });
      return {
        conversation: summary(touched),
        question: messageInfo(asked),
        answer: messageInfo(answered),
      };
    });
  }

  list(
    principal: Principal,
    query: AiConversationQuery,
  ): Promise<{ items: AiConversationSummary[]; total: number }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const where = { tenantId, userId: principal.userId };
      const [rows, total] = await Promise.all([
        tx.aiConversation.findMany({
          where,
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
          select: { id: true, title: true, updatedAt: true },
        }),
        tx.aiConversation.count({ where }),
      ]);
      return { items: rows.map(summary), total };
    });
  }

  get(principal: Principal, id: string): Promise<AiConversationDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const row = await tx.aiConversation.findFirst({
        where: { tenantId, id, userId: principal.userId },
        select: {
          id: true,
          title: true,
          updatedAt: true,
          messages: {
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: {
              ...MESSAGE,
              feedback: { where: { userId: principal.userId }, select: { rating: true } },
            },
          },
        },
      });
      if (!row) throw notFound('conversation');
      return {
        ...summary(row),
        messages: row.messages.map((message) =>
          messageInfo(message, message.feedback[0]?.rating ?? null),
        ),
      };
    });
  }

  remove(principal: Principal, id: string): Promise<void> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const deleted = await tx.aiConversation.deleteMany({
        where: { tenantId, id, userId: principal.userId },
      });
      if (deleted.count === 0) throw notFound('conversation');
    });
  }
}
