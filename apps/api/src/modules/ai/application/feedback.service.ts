import { Injectable } from '@nestjs/common';
import type { AiMessageInfo } from '@rentflow/types';
import type { AiFeedbackInput } from '@rentflow/validation';
import { TenantDb } from '../../../common/database/tenant-db.service.js';
import type { Principal } from '../../../common/http/request-context.js';
import { notFound } from '../../catalog/application/catalog.support.js';
import { messageInfo } from './conversation.service.js';

/** Whether an answer helped. Only the person it was written for can say. */
@Injectable()
export class FeedbackService {
  constructor(private readonly tenantDb: TenantDb) {}

  rate(principal: Principal, messageId: string, input: AiFeedbackInput): Promise<AiMessageInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const message = await tx.aiMessage.findFirst({
        where: {
          tenantId,
          id: messageId,
          role: 'ASSISTANT',
          conversation: { userId: principal.userId },
        },
        select: {
          id: true,
          role: true,
          content: true,
          intent: true,
          confidence: true,
          provider: true,
          data: true,
          createdAt: true,
        },
      });
      if (!message) throw notFound('answer');
      const saved = await tx.aiFeedback.upsert({
        where: {
          tenantId_messageId_userId: { tenantId, messageId, userId: principal.userId },
        },
        create: {
          tenantId,
          messageId,
          userId: principal.userId,
          rating: input.rating,
          comment: input.comment,
        },
        update: { rating: input.rating, comment: input.comment },
        select: { rating: true },
      });
      return messageInfo(message, saved.rating);
    });
  }
}
