import type { AiFact, AiIntent, AiLink, AiProviderName } from '@rentflow/types';
import type { Principal } from '../../../common/http/request-context.js';

export interface AiQuestion {
  message: string;
  /** Who is asking. Every record read for the answer is limited to what they may see. */
  principal: Principal;
  now: Date;
}

export interface AiAnswer {
  text: string;
  intent: AiIntent;
  /** 0 to 1. */
  confidence: number;
  facts: AiFact[];
  links: AiLink[];
  suggestions: string[];
}

/**
 * Something that answers a question. Providers only ever read: nothing a
 * provider returns changes a booking, a payment, a price or stock.
 */
export interface AiProvider {
  readonly name: AiProviderName;
  answer(question: AiQuestion): Promise<AiAnswer>;
}
