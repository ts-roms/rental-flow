import { Injectable } from '@nestjs/common';
import type { VoiceAdapter, VoiceAnswer, VoiceRequest } from '@rentflow/voice-core';
import type { Principal } from '../../../common/http/request-context.js';
import { AiProviderFactory } from './ai-provider.factory.js';

/**
 * RentFlow's side of the voice assistant. It hands the cleaned words to
 * whichever assistant provider is configured, as the person who asked, so
 * permissions, plan limits and the confidence threshold apply to spoken
 * questions exactly as they do to typed ones. The assistant only reads, so no
 * answer carries a proposed change.
 */
@Injectable()
export class RentflowVoiceAdapter implements VoiceAdapter<Principal> {
  readonly id = 'rentflow';

  constructor(private readonly providers: AiProviderFactory) {}

  async answer(request: VoiceRequest<Principal>): Promise<VoiceAnswer> {
    const answer = await this.providers.current().answer({
      message: request.message,
      principal: request.principal,
      now: request.now,
    });
    return {
      text: answer.text,
      intent: answer.intent,
      confidence: answer.confidence,
      facts: answer.facts,
      links: answer.links,
      suggestions: answer.suggestions,
    };
  }
}
