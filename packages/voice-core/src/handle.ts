import type { VoiceAdapter, VoiceAnswer } from './adapter.js';
import { normalizeTranscript, type NormalizeOptions } from './normalize.js';

export interface VoiceReply extends VoiceAnswer {
  /** The words the adapter actually received, so the screen can show what was heard. */
  heard: string;
  /** True when the answer proposes a change: the host must ask the person to confirm on screen. */
  requiresConfirmation: boolean;
}

export interface HandleVoiceOptions extends NormalizeOptions {
  now?: Date;
}

/**
 * The one way a spoken or typed message reaches an adapter. It cleans the
 * transcript, passes on the principal exactly as the host verified it, and
 * marks any proposed change as needing on-screen confirmation.
 */
export async function handleVoiceCommand<TPrincipal>(
  adapter: VoiceAdapter<TPrincipal>,
  transcript: string,
  principal: TPrincipal,
  options: HandleVoiceOptions = {},
): Promise<VoiceReply> {
  const heard = normalizeTranscript(transcript, options);
  const answer = await adapter.answer({
    message: heard,
    principal,
    now: options.now ?? new Date(),
  });
  return { ...answer, heard, requiresConfirmation: answer.proposedAction !== undefined };
}
