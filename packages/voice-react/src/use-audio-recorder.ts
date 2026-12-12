'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  baseMimeType,
  bytesToBase64,
  pickRecordingType,
  type RecordedMimeType,
} from './audio-recorder';

/** Low on purpose: speech stays clear and twenty seconds is only about 60 KB. */
const BITS_PER_SECOND = 24_000;

export interface Recording {
  /** Base64 of the recorded audio. */
  audio: string;
  mimeType: RecordedMimeType;
}

export interface UseAudioRecorderOptions {
  /** Recording stops by itself after this long. */
  maxSeconds: number;
  onRecorded: (recording: Recording) => void;
}

export interface AudioRecorderState {
  supported: boolean;
  recording: boolean;
  error: string | null;
  start: () => void;
  stop: () => void;
}

function describeMicrophoneError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'The microphone is blocked. Allow it in the browser to use voice.';
  }
  if (name === 'NotFoundError') return 'No microphone was found.';
  return 'The microphone could not be used. Type the question instead.';
}

/**
 * Records one spoken question with the microphone, for sending to a server
 * that turns it into text. Nothing is kept: the recording is handed to
 * `onRecorded` and dropped.
 */
export function useAudioRecorder({
  maxSeconds,
  onRecorded,
}: UseAudioRecorderOptions): AudioRecorderState {
  const [supported, setSupported] = useState(false);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handler = useRef(onRecorded);
  useEffect(() => {
    handler.current = onRecorded;
  }, [onRecorded]);

  useEffect(() => {
    setSupported(
      typeof MediaRecorder !== 'undefined' &&
        typeof navigator !== 'undefined' &&
        !!navigator.mediaDevices?.getUserMedia &&
        pickRecordingType((type) => MediaRecorder.isTypeSupported(type)) !== null,
    );
    return () => {
      if (timer.current) clearTimeout(timer.current);
      // Leaving the page drops the recording instead of sending it.
      const active = recorder.current;
      if (active) {
        active.onstop = null;
        if (active.state !== 'inactive') active.stop();
        active.stream.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }, []);

  const start = useCallback(() => {
    if (recorder.current) return;
    const type = pickRecordingType((candidate) => MediaRecorder.isTypeSupported(candidate));
    if (!type) return;
    setError(null);
    setRecording(true);
    navigator.mediaDevices
      .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      .then((stream) => {
        const next = new MediaRecorder(stream, {
          mimeType: type,
          audioBitsPerSecond: BITS_PER_SECOND,
        });
        const chunks: Blob[] = [];
        next.ondataavailable = (event) => {
          if (event.data.size > 0) chunks.push(event.data);
        };
        next.onstop = () => {
          stream.getTracks().forEach((track) => track.stop());
          recorder.current = null;
          setRecording(false);
          const mimeType = baseMimeType(next.mimeType || type);
          if (!mimeType || chunks.length === 0) return;
          void new Blob(chunks, { type: next.mimeType || type }).arrayBuffer().then((buffer) => {
            handler.current({ audio: bytesToBase64(new Uint8Array(buffer)), mimeType });
          });
        };
        recorder.current = next;
        next.start();
        timer.current = setTimeout(stop, maxSeconds * 1000);
      })
      .catch((cause: unknown) => {
        recorder.current = null;
        setRecording(false);
        setError(describeMicrophoneError(cause));
      });
  }, [maxSeconds, stop]);

  return { supported, recording, error, start, stop };
}
