import { describe, expect, it } from 'vitest';
import { recognitionConstructor, recognitionErrorMessage } from './speech-api';

describe('recognitionConstructor', () => {
  it('finds the standard or the prefixed recogniser, and null when there is none', () => {
    class Standard {}
    class Prefixed {}
    expect(recognitionConstructor({ SpeechRecognition: Standard as never })).toBe(Standard);
    expect(recognitionConstructor({ webkitSpeechRecognition: Prefixed as never })).toBe(Prefixed);
    expect(recognitionConstructor({})).toBeNull();
  });
});

describe('recognitionErrorMessage', () => {
  it('explains a blocked microphone and stays quiet when the person stopped it', () => {
    expect(recognitionErrorMessage('not-allowed')).toMatch(/blocked/);
    expect(recognitionErrorMessage('aborted')).toBeNull();
    expect(recognitionErrorMessage('something-new')).toMatch(/Type the question/);
  });
});
