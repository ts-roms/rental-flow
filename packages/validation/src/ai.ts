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

/** About 20 seconds of speech is far below this; it only stops a runaway upload. */
export const AI_AUDIO_MAX_BASE64_LENGTH = 400_000;

export const aiTranscribeSchema = z.object({
  /** The recording, base64 encoded. */
  audio: z
    .string()
    .min(100, 'Nothing was recorded')
    .max(AI_AUDIO_MAX_BASE64_LENGTH, 'The recording is too long')
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'The recording is not valid'),
  mimeType: z.enum(['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/wav']),
});
export type AiTranscribeInput = z.infer<typeof aiTranscribeSchema>;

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
