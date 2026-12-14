import type { VoiceGender } from '@rentflow/voice-react';

const STORAGE_KEY = 'rentflow-voice';
const CHANGE_EVENT = 'rentflow-voice-change';

export const VOICE_CHOICES: readonly { value: VoiceGender; label: string }[] = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
];

/** Which voice answers are read in. Remembered in this browser; female until a choice is made. */
export function voicePreference(): VoiceGender {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'male' ? 'male' : 'female';
  } catch {
    // Storage can be unavailable (private mode); the default then applies.
    return 'female';
  }
}

export function setVoicePreference(gender: VoiceGender): void {
  try {
    localStorage.setItem(STORAGE_KEY, gender);
  } catch {
    // The choice then lasts until the page is closed.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Follows the choice made here, in the other assistant on the page, and in other tabs. */
export function subscribeToVoicePreference(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}
