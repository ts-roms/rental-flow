import { Inject, Injectable } from '@nestjs/common';
import {
  AI_MESSAGE_MAX_LENGTH,
  AiErrorCodes,
  SaasErrorCodes,
  type AiChatReply,
  type AiStatus,
} from '@rentflow/types';
import type { AiChatInput } from '@rentflow/validation';
import { ENV, type ApiEnv } from '../../../common/config/config.module.js';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';
import { normalizeTranscript } from '@rentflow/voice-core';
import { examplesFor } from '../domain/response-generator.js';
import { AiProviderFactory } from './ai-provider.factory.js';
import { ConversationService } from './conversation.service.js';

/** Roughly how many characters a token is, for keeping answers within AI_MAX_RESPONSE_TOKENS. */
const CHARS_PER_TOKEN = 4;

/**
 * The assistant's entry point. It is switched on by AI_ENABLED, by the
 * business's plan (`ai_assistant`) and by the `ai.use` permission; the last
 * two are checked before a request gets here.
 */
@Injectable()
export class AiService {
  constructor(
    private readonly providers: AiProviderFactory,
    private readonly conversations: ConversationService,
    @Inject(ENV) private readonly env: ApiEnv,
  ) {}

  /** Refuses when the assistant is switched off for the whole installation. */
  ensureEnabled(): void {
    if (!this.env.AI_ENABLED) {
      throw new AppException(503, AiErrorCodes.AI_DISABLED, 'The assistant is switched off.');
    }
  }

  /**
   * Recorded questions need the assistant as well as the voice feature. The
   * route's own check covers the voice feature, so this one adds the assistant.
   */
  ensureVoiceAllowed(principal: Principal): void {
    this.ensureEnabled();
    if (!principal.features.has('ai_assistant')) {
      throw new AppException(
        403,
        SaasErrorCodes.FEATURE_NOT_IN_PLAN,
        this.env.DEPLOYMENT_MODE === 'onprem'
          ? 'This feature is not included in your licence.'
          : 'This feature is not included in your plan.',
      );
    }
  }

  status(principal: Principal): AiStatus {
    const provider = this.providers.current();
    return {
      enabled: this.env.AI_ENABLED,
      provider: provider.name,
      builtIn: provider.name === 'heuristic',
      examples: this.env.AI_ENABLED
        ? examplesFor((permission) => principal.permissions.has(permission))
        : [],
      // Recordings go to an outside service, so they are a plan feature of their own.
      voice:
        this.env.VOICE_PROVIDER === 'whisper' && principal.features.has('voice_transcription')
          ? 'whisper'
          : 'browser',
    };
  }

  async chat(principal: Principal, input: AiChatInput, now = new Date()): Promise<AiChatReply> {
    this.ensureEnabled();
    const provider = this.providers.current();
    // A spoken question is tidied first, and the conversation keeps the words as they were read.
    const message =
      input.source === 'voice'
        ? normalizeTranscript(input.message, { maxLength: AI_MESSAGE_MAX_LENGTH }) || input.message
        : input.message;
    const answer = await provider.answer({ principal, message, now });
    const limit = this.env.AI_MAX_RESPONSE_TOKENS * CHARS_PER_TOKEN;
    const text =
      answer.text.length > limit ? `${answer.text.slice(0, limit - 1).trimEnd()}…` : answer.text;
    return this.conversations.record(
      principal,
      input.conversationId,
      message,
      { ...answer, text },
      provider.name,
    );
  }
}
