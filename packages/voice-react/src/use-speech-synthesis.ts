'use client';

import { toSpeakable } from '@rentflow/voice-core';
import { useCallback, useEffect, useState } from 'react';
import { chooseVoice, type VoiceGender } from './voice-choice';

export interface SpeechSynthesisState {
  supported: boolean;
  speaking: boolean;
  /** `as` reads it in the other voice, for a sample of a choice just made. */
  speak: (text: string, as?: VoiceGender) => void;
  cancel: () => void;
}

/** Reads text aloud with the browser's own voices, a woman's or a man's as chosen. */
export function useSpeechSynthesis(
  lang = 'en-PH',
  gender: VoiceGender = 'female',
): SpeechSynthesisState {
  const [supported, setSupported] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    setSupported(typeof window !== 'undefined' && 'speechSynthesis' in window);
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const cancel = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
  }, []);

  const speak = useCallback(
    (text: string, as: VoiceGender = gender) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      const words = toSpeakable(text);
      if (!words) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(words);
      utterance.lang = lang;
      // Voices load after the page does, so they are read when speaking, not before.
      const chosen = chooseVoice(window.speechSynthesis.getVoices(), as, lang);
      if (chosen.voice) utterance.voice = chosen.voice;
      utterance.pitch = chosen.pitch;
      utterance.onstart = () => setSpeaking(true);
      utterance.onend = () => setSpeaking(false);
      utterance.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(utterance);
    },
    [lang, gender],
  );

  return { supported, speaking, speak, cancel };
}
