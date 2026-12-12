import { describe, expect, it, vi } from 'vitest';
import type { ApiEnv } from '../../../common/config/config.module.js';
import type { Principal } from '../../../common/http/request-context.js';
import type { AiProviderFactory } from './ai-provider.factory.js';
import type { AiAnswer, AiProvider } from './ai-provider.js';
import { AiService } from './ai.service.js';
import type { ConversationService } from './conversation.service.js';

const answer: AiAnswer = {
  text: 'ok',
  intent: 'overdue',
  confidence: 0.9,
  facts: [],
  links: [],
  suggestions: [],
};

function setup() {
  const provider: AiProvider = { name: 'heuristic', answer: vi.fn(async () => answer) };
  const record = vi.fn(async (..._args: unknown[]) => ({}));
  const service = new AiService(
    { current: () => provider } as unknown as AiProviderFactory,
    { record } as unknown as ConversationService,
    { AI_ENABLED: true, AI_MAX_RESPONSE_TOKENS: 1000 } as ApiEnv,
  );
  return { provider, record, service };
}

const principal = {} as Principal;

describe('AiService.chat', () => {
  it('tidies a spoken question and keeps the tidied words in the conversation', async () => {
    const { provider, record, service } = setup();
    await service.chat(principal, {
      message: 'um where is booking b k dash 7 f 3 k 9 q',
      source: 'voice',
    });
    expect(provider.answer).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'where is booking bk-7f3k9q' }),
    );
    expect(record.mock.calls[0]?.[2]).toBe('where is booking bk-7f3k9q');
  });

  it('uses a typed question exactly as written', async () => {
    const { provider, service } = setup();
    await service.chat(principal, { message: 'um two pm', source: 'typed' });
    expect(provider.answer).toHaveBeenCalledWith(expect.objectContaining({ message: 'um two pm' }));
  });
});
