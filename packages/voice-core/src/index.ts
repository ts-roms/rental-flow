export type {
  VoiceAdapter,
  VoiceAnswer,
  VoiceFact,
  VoiceLink,
  VoiceProposedAction,
  VoiceRequest,
} from './adapter.js';
export { handleVoiceCommand, type HandleVoiceOptions, type VoiceReply } from './handle.js';
export { normalizeTranscript, type NormalizeOptions } from './normalize.js';
export { toSpeakable } from './speakable.js';
