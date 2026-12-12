import { handleVoiceCommand } from '@rentflow/voice-core';
import { describe, expect, it, vi } from 'vitest';
import type { Principal } from '../../../common/http/request-context.js';
import type { AiAnswer, AiProvider } from './ai-provider.js';
import type { AiProviderFactory } from './ai-provider.factory.js';
import { RentflowVoiceAdapter } from './rentflow-voice.adapter.js';

const answer: AiAnswer = {
  text: '3 rentals are overdue.',
  intent: 'overdue',
  confidence: 0.9,
  facts: [{ label: 'Overdue', value: '3' }],
  links: [],
  suggestions: [],
};

describe('RentflowVoiceAdapter', () => {
  it('asks the configured provider as the same person, with the cleaned words', async () => {
    const provider: AiProvider = { name: 'heuristic', answer: vi.fn(async () => answer) };
    const adapter = new RentflowVoiceAdapter({
      current: () => provider,
    } as unknown as AiProviderFactory);
    const principal = { permissions: new Set(['ai.use']) } as unknown as Principal;

    const reply = await handleVoiceCommand(adapter, 'um which rentals are overdue', principal);

    expect(provider.answer).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'which rentals are overdue', principal }),
    );
    expect(reply.text).toBe(answer.text);
    expect(reply.heard).toBe('which rentals are overdue');
    expect(reply.requiresConfirmation).toBe(false);
  });
});
