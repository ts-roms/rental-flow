import { describe, expect, it } from 'vitest';
import {
  handleVoiceCommand,
  normalizeTranscript,
  toSpeakable,
  type VoiceAdapter,
} from './index.js';

describe('normalizeTranscript', () => {
  it('leaves typed questions as they are', () => {
    for (const q of [
      'Which rentals are overdue?',
      'Where is booking BK-7F3K9Q?',
      'revenue this month',
    ]) {
      expect(normalizeTranscript(q)).toBe(q);
    }
  });

  it('drops filler sounds and extra spaces', () => {
    expect(normalizeTranscript('um  show   me uh overdue rentals')).toBe('show me overdue rentals');
  });

  it('removes the wake phrase only at the start', () => {
    const options = { wakePhrases: ['hey rentflow'] };
    expect(normalizeTranscript('Hey RentFlow, what is overdue', options)).toBe('what is overdue');
    expect(normalizeTranscript('tell hey rentflow later', options)).toBe('tell hey rentflow later');
  });

  it('turns spoken numbers into digits', () => {
    expect(normalizeTranscript('is it free at two pm')).toBe('is it free at 2 pm');
    expect(normalizeTranscript('revenue for the last twenty one days')).toBe(
      'revenue for the last 21 days',
    );
  });

  it('keeps a pronoun "one" as a word', () => {
    expect(normalizeTranscript('which one is late')).toBe('which one is late');
    expect(normalizeTranscript('book it for one pm')).toBe('book it for 1 pm');
  });

  it('joins a spelled-out booking reference', () => {
    expect(normalizeTranscript('where is booking b k dash 7 f 3 k 9 q')).toBe(
      'where is booking bk-7f3k9q',
    );
    expect(normalizeTranscript('status of bk dash a b c d one two')).toBe('status of bk-abcd12');
    expect(normalizeTranscript('bk dash 7F3K9Q status')).toBe('bk-7f3k9q status');
  });

  it('leaves "bk dash" alone when no reference follows', () => {
    expect(normalizeTranscript('bk dash please')).toBe('bk dash please');
  });

  it('caps the length', () => {
    expect(normalizeTranscript('a'.repeat(50), { maxLength: 10 })).toHaveLength(10);
  });
});

describe('toSpeakable', () => {
  it('reads money and drops markup', () => {
    expect(toSpeakable('**Revenue:** PHP 12,500.00\n- 3 overdue [open](/app/rentals)')).toBe(
      'Revenue: 12500 pesos. 3 overdue open',
    );
  });
});

describe('handleVoiceCommand', () => {
  const principal = { id: 'user-1' };
  const adapter = (action = false): VoiceAdapter<typeof principal> => ({
    id: 'test',
    answer: async ({ message, principal: p }) => ({
      text: `${p.id}:${message}`,
      intent: 'echo',
      confidence: 1,
      facts: [],
      links: [],
      suggestions: [],
      ...(action ? { proposedAction: { kind: 'x.cancel', summary: 'Cancel it' } } : {}),
    }),
  });

  it('passes the cleaned words and the verified principal to the adapter', async () => {
    const reply = await handleVoiceCommand(adapter(), 'um what is overdue', principal);
    expect(reply.heard).toBe('what is overdue');
    expect(reply.text).toBe('user-1:what is overdue');
    expect(reply.requiresConfirmation).toBe(false);
  });

  it('flags a proposed change for confirmation', async () => {
    const reply = await handleVoiceCommand(adapter(true), 'cancel it', principal);
    expect(reply.requiresConfirmation).toBe(true);
  });
});
