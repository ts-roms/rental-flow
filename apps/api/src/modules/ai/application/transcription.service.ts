import { Inject, Injectable, Logger } from '@nestjs/common';
import { AI_VOICE_MAX_SECONDS, AiErrorCodes, type AiTranscript } from '@rentflow/types';
import type { AiTranscribeInput } from '@rentflow/validation';
import { ENV, type ApiEnv } from '../../../common/config/config.module.js';
import { AppException } from '../../../common/http/app.exception.js';

/** A recording shorter than this holds no words. */
const MIN_AUDIO_BYTES = 300;
/** Words the speech model is nudged toward, so "BK" and "check-out" are heard as such. */
const VOCABULARY = 'Rental business. Booking BK-, rentals, overdue, check-out, check-in, deposit.';
const FILE_EXTENSIONS: Record<AiTranscribeInput['mimeType'], string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'mp4',
  'audio/wav': 'wav',
};

/**
 * Turns a recorded question into text with an OpenAI-compatible speech-to-text
 * service. The recording is held in memory for the one request: it is never
 * written to disk, stored or logged, and neither is what was said.
 */
@Injectable()
export class TranscriptionService {
  private readonly logger = new Logger(TranscriptionService.name);

  constructor(@Inject(ENV) private readonly env: ApiEnv) {}

  async transcribe(input: AiTranscribeInput): Promise<AiTranscript> {
    if (this.env.VOICE_PROVIDER !== 'whisper' || !this.env.VOICE_TRANSCRIBE_API_KEY) {
      throw new AppException(
        409,
        AiErrorCodes.VOICE_UNAVAILABLE,
        'Recorded questions are not switched on. Use the browser microphone or type the question.',
      );
    }
    const audio = Buffer.from(input.audio, 'base64');
    if (audio.length < MIN_AUDIO_BYTES) return { text: '' };

    const form = new FormData();
    form.append(
      'file',
      new Blob([new Uint8Array(audio)], { type: input.mimeType }),
      `question.${FILE_EXTENSIONS[input.mimeType]}`,
    );
    form.append('model', this.env.VOICE_TRANSCRIBE_MODEL);
    form.append('response_format', 'json');
    form.append('prompt', VOCABULARY);
    if (this.env.VOICE_TRANSCRIBE_LANGUAGE)
      form.append('language', this.env.VOICE_TRANSCRIBE_LANGUAGE);

    let response: Response;
    try {
      response = await fetch(
        `${this.env.VOICE_TRANSCRIBE_URL.replace(/\/+$/, '')}/audio/transcriptions`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.env.VOICE_TRANSCRIBE_API_KEY}` },
          body: form,
          signal: AbortSignal.timeout((AI_VOICE_MAX_SECONDS + 10) * 1000),
        },
      );
    } catch (error) {
      this.logger.warn(
        `Speech service not reached: ${error instanceof Error ? error.name : 'error'}`,
      );
      throw this.failed();
    }
    if (!response.ok) {
      this.logger.warn(`Speech service answered ${response.status}`);
      throw this.failed();
    }
    const body = (await response.json().catch(() => null)) as { text?: unknown } | null;
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    // Some models repeat the hint when they hear silence.
    return { text: text === VOCABULARY ? '' : text };
  }

  private failed(): AppException {
    return new AppException(
      502,
      AiErrorCodes.TRANSCRIPTION_FAILED,
      'The recording could not be turned into text. Try again or type the question.',
    );
  }
}
