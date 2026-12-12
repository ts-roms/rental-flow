import { describe, expect, it } from 'vitest';
import { baseMimeType, bytesToBase64, pickRecordingType } from './audio-recorder';

describe('pickRecordingType', () => {
  it('takes the first format the browser can record', () => {
    expect(pickRecordingType(() => true)).toBe('audio/webm;codecs=opus');
    expect(pickRecordingType((t) => t === 'audio/mp4')).toBe('audio/mp4');
    expect(pickRecordingType(() => false)).toBeNull();
  });
});

describe('baseMimeType', () => {
  it('drops the codec and refuses formats the server does not take', () => {
    expect(baseMimeType('audio/webm;codecs=opus')).toBe('audio/webm');
    expect(baseMimeType('Audio/MP4')).toBe('audio/mp4');
    expect(baseMimeType('video/mp4')).toBeNull();
  });
});

describe('bytesToBase64', () => {
  it('matches the standard encoding, including for long recordings', () => {
    const bytes = Uint8Array.from({ length: 100_000 }, (_, i) => i % 256);
    expect(bytesToBase64(bytes)).toBe(
      btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')),
    );
  });
});
