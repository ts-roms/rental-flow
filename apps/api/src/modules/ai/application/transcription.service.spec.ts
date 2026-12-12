import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiEnv } from '../../../common/config/config.module.js';
import { AppException } from '../../../common/http/app.exception.js';
import { TranscriptionService } from './transcription.service.js';

const audio = Buffer.alloc(2000, 1).toString('base64');
const input = { audio, mimeType: 'audio/webm' as const };

function service(overrides: Partial<ApiEnv> = {}) {
  return new TranscriptionService({
    VOICE_PROVIDER: 'whisper',
    VOICE_TRANSCRIBE_URL: 'https://speech.example/v1/',
    VOICE_TRANSCRIBE_MODEL: 'test-model',
    VOICE_TRANSCRIBE_API_KEY: 'test-key-123',
    ...overrides,
  } as ApiEnv);
}

afterEach(() => vi.unstubAllGlobals());

describe('TranscriptionService', () => {
  it('refuses when recorded questions are not switched on', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(service({ VOICE_PROVIDER: 'browser' }).transcribe(input)).rejects.toMatchObject({
      status: 409,
      code: 'VOICE_UNAVAILABLE',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the recording to the configured service with the key and returns the words', async () => {
    const fetchMock = vi.fn(async () => Response.json({ text: ' Which rentals are overdue? ' }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await service({ VOICE_TRANSCRIBE_LANGUAGE: 'tl' }).transcribe(input);

    expect(result.text).toBe('Which rentals are overdue?');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://speech.example/v1/audio/transcriptions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer test-key-123');
    const form = init.body as FormData;
    expect(form.get('model')).toBe('test-model');
    expect(form.get('language')).toBe('tl');
    expect((form.get('file') as File).name).toBe('question.webm');
  });

  it('does not call the service for a recording with no sound in it', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const tiny = Buffer.alloc(50).toString('base64');
    await expect(service().transcribe({ ...input, audio: tiny })).resolves.toEqual({ text: '' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports a failing service without passing its reply on', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('secret detail from the provider', { status: 500 })),
    );
    const error = await service()
      .transcribe(input)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppException);
    expect(error).toMatchObject({ status: 502, code: 'TRANSCRIPTION_FAILED' });
    expect((error as AppException).message).not.toContain('secret detail');
  });

  it('reports a service that cannot be reached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('fetch failed'))),
    );
    await expect(service().transcribe(input)).rejects.toMatchObject({
      code: 'TRANSCRIPTION_FAILED',
    });
  });
});
