import { UPLOAD_MIME_TYPES } from '@rentflow/types';
import { describe, expect, it } from 'vitest';
import { matchesFileType, SIGNATURE_BYTES } from './file-signature.js';

const bytes = (...values: number[]) => Uint8Array.from(values);
const text = (value: string) => new TextEncoder().encode(value);

const SAMPLES: Record<string, Uint8Array> = {
  'image/jpeg': bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1),
  'image/png': bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d),
  'image/webp': bytes(0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50),
  'application/pdf': text('%PDF-1.7\n%âãÏ'),
};

describe('matchesFileType', () => {
  it('knows every type that may be uploaded', () => {
    for (const type of UPLOAD_MIME_TYPES) {
      expect(matchesFileType(SAMPLES[type]!.slice(0, SIGNATURE_BYTES), type), type).toBe(true);
    }
  });

  it('refuses a file of one kind announced as another', () => {
    for (const announced of UPLOAD_MIME_TYPES) {
      for (const [actual, sample] of Object.entries(SAMPLES)) {
        if (actual === announced) continue;
        expect(matchesFileType(sample, announced), `${actual} as ${announced}`).toBe(false);
      }
    }
  });

  it('refuses scripts, pages, programs, short files and unknown types', () => {
    for (const sample of [
      text('<html><script>alert(1)</script>'),
      text('<svg xmlns="http://www.w3.org/2000/svg">'),
      text('MZ\u0090\u0000 this is a program'),
      text('RIFF....WAVEfmt '),
      bytes(0xff, 0xd8),
      bytes(),
    ]) {
      for (const type of UPLOAD_MIME_TYPES) expect(matchesFileType(sample, type)).toBe(false);
    }
    expect(matchesFileType(SAMPLES['image/png']!, 'image/svg+xml')).toBe(false);
    expect(matchesFileType(SAMPLES['image/png']!, 'text/html')).toBe(false);
  });
});
