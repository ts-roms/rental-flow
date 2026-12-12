import { AI_MESSAGE_MAX_LENGTH } from '@rentflow/types';
import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';

const uuid = z.uuid();

export const aiChatSchema = z.object({
  /** Leave out to start a new conversation. */
  conversationId: uuid.optional(),
  message: z
    .string()
    .trim()
    .min(1, 'Write a question')
    .max(AI_MESSAGE_MAX_LENGTH, `Keep a question to ${AI_MESSAGE_MAX_LENGTH} characters`),
  /** Spoken questions are tidied before they are read; typed ones are used as written. */
  source: z.enum(['typed', 'voice']).optional(),
});
export type AiChatInput = z.infer<typeof aiChatSchema>;

export const aiFeedbackSchema = z.object({
  rating: z.enum(['HELPFUL', 'NOT_HELPFUL']),
  comment: z.string().trim().max(500).default(''),
});
export type AiFeedbackInput = z.infer<typeof aiFeedbackSchema>;
export type AiFeedbackBody = z.input<typeof aiFeedbackSchema>;

export const aiConversationQuerySchema = paginationQuerySchema.pick({ page: true, pageSize: true });
export type AiConversationQuery = z.infer<typeof aiConversationQuerySchema>;

export const aiRecommendationQuerySchema = z.object({
  status: z.enum(['OPEN', 'DISMISSED', 'DONE']).default('OPEN'),
});
export type AiRecommendationQuery = z.infer<typeof aiRecommendationQuerySchema>;

export const aiRecommendationResolveSchema = z.object({
  status: z.enum(['DISMISSED', 'DONE']),
});
export type AiRecommendationResolveInput = z.infer<typeof aiRecommendationResolveSchema>;
