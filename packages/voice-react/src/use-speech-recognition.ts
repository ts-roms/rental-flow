'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  recognitionConstructor,
  recognitionErrorMessage,
  type RecognitionEventLike,
  type RecognitionLike,
} from './speech-api';

export interface UseSpeechRecognitionOptions {
  /** BCP 47 tag such as "en-PH". */
  lang?: string;
  /** Called once with the finished sentence. */
  onFinal: (transcript: string) => void;
}

export interface SpeechRecognitionState {
  /** False in browsers without speech recognition (Firefox, for one). */
  supported: boolean;
  listening: boolean;
  /** What has been heard so far, before it is final. */
  interim: string;
  error: string | null;
  start: () => void;
  stop: () => void;
}

/** One question at a time: listening ends by itself after a pause. */
export function useSpeechRecognition({
  lang = 'en-PH',
  onFinal,
}: UseSpeechRecognitionOptions): SpeechRecognitionState {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);
  const recognition = useRef<RecognitionLike | null>(null);
  const finalText = useRef('');
  const handler = useRef(onFinal);
  useEffect(() => {
    handler.current = onFinal;
  }, [onFinal]);

  // Support is only known in the browser, so it is read after the first render.
  useEffect(() => {
    setSupported(recognitionConstructor() !== null);
    return () => recognition.current?.abort();
  }, []);

  const start = useCallback(() => {
    const Recognition = recognitionConstructor();
    if (!Recognition || recognition.current) return;
    const next = new Recognition();
    next.lang = lang;
    next.continuous = false;
    next.interimResults = true;
    finalText.current = '';
    next.onresult = (event: RecognitionEventLike) => {
      let heard = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (!result) continue;
        if (result.isFinal) finalText.current += ` ${result[0].transcript}`;
        else heard += result[0].transcript;
      }
      setInterim(heard || finalText.current.trim());
    };
    next.onerror = (event) => setError(recognitionErrorMessage(event.error));
    next.onend = () => {
      recognition.current = null;
      setListening(false);
      setInterim('');
      const sentence = finalText.current.trim();
      finalText.current = '';
      if (sentence) handler.current(sentence);
    };
    setError(null);
    recognition.current = next;
    setListening(true);
    try {
      next.start();
    } catch {
      recognition.current = null;
      setListening(false);
      setError('Voice could not be started. Try again.');
    }
  }, [lang]);

  const stop = useCallback(() => recognition.current?.stop(), []);

  return { supported, listening, interim, error, start, stop };
}
