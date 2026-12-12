/** Recording formats in order of preference. Browsers support different ones: Safari only records mp4. */
const PREFERRED_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/mp4',
];

export type RecordedMimeType = 'audio/webm' | 'audio/ogg' | 'audio/mp4' | 'audio/wav';

/** The first format the browser can record, or null when it can record none. */
export function pickRecordingType(isSupported: (type: string) => boolean): string | null {
  return PREFERRED_TYPES.find((type) => isSupported(type)) ?? null;
}

/** "audio/webm;codecs=opus" becomes "audio/webm", which is what the server accepts. */
export function baseMimeType(type: string): RecordedMimeType | null {
  const base = type.split(';')[0]?.trim().toLowerCase();
  return base === 'audio/webm' ||
    base === 'audio/ogg' ||
    base === 'audio/mp4' ||
    base === 'audio/wav'
    ? base
    : null;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}
