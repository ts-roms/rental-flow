import { Inject, Injectable } from '@nestjs/common';
import { AI_INTENT_PERMISSIONS } from '@rentflow/types';
import { ENV, type ApiEnv } from '../../../common/config/config.module.js';
import { scoreConfidence } from '../domain/confidence-scorer.js';
import { detectIntent } from '../domain/intent-detector.js';
import {
  generateResponse,
  notAllowed,
  notUnderstood,
  type Draft,
  type Reader,
} from '../domain/response-generator.js';
import type { AiAnswer, AiProvider, AiQuestion } from './ai-provider.js';
import { ContextRetrievalService } from './context-retrieval.service.js';

/**
 * Answers from fixed rules over the business's own records. No outside
 * service is called and no credentials are needed.
 *
 * The steps, in order: read the wording (IntentDetector), check the person may
 * see that kind of record, fetch the records as that person
 * (ContextRetrievalService), apply the rules (RuleEngine), write the answer
 * from a template (ResponseGenerator), and score it (ConfidenceScorer). An
 * answer scoring under AI_CONFIDENCE_THRESHOLD is replaced by one that says
 * the question was not understood.
 */
@Injectable()
export class HeuristicProvider implements AiProvider {
  readonly name = 'heuristic' as const;

  constructor(
    private readonly retrieval: ContextRetrievalService,
    @Inject(ENV) private readonly env: ApiEnv,
  ) {}

  async answer(question: AiQuestion): Promise<AiAnswer> {
    const { principal, message, now } = question;
    const place = await this.retrieval.place(now);
    const reader: Reader = {
      timezone: place.timezone,
      currency: place.currency,
      can: (permission) => principal.permissions.has(permission),
    };
    const detection = detectIntent(message, place.today);
    const finish = (draft: Draft, intent = detection.intent): AiAnswer => {
      const confidence = scoreConfidence(detection.score, draft.grounding);
      if (intent !== 'unknown' && confidence < this.env.AI_CONFIDENCE_THRESHOLD) {
        const fallback = notUnderstood(reader);
        return { ...fallback, intent: 'unknown', confidence };
      }
      return { ...draft, intent, confidence };
    };

    // The check comes before any record is read: a refusal is never built from data.
    const needs = AI_INTENT_PERMISSIONS[detection.intent];
    if (needs && !principal.permissions.has(needs)) {
      return finish(notAllowed(detection.intent, reader));
    }
    const context = await this.retrieval.retrieve(principal, message, detection, place, now);
    return finish(generateResponse(context, reader));
  }
}
