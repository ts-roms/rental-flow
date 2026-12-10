import { pino, type LevelWithSilent, type Logger } from 'pino';

export type { Logger } from 'pino';

export interface CreateLoggerOptions {
  service: string;
  level: LevelWithSilent;
}

/** Paths whose values must never be written to logs. */
export const REDACTED_PATHS = [
  'password',
  'passwordHash',
  'token',
  'refreshToken',
  'accessToken',
  'secret',
  'authorization',
  'cookie',
  '*.password',
  '*.passwordHash',
  '*.token',
  '*.refreshToken',
  '*.accessToken',
  '*.secret',
  'headers.authorization',
  'headers.cookie',
] as const;

/** Structured JSON logger shared by every RentFlow process. */
export function createLogger(options: CreateLoggerOptions): Logger {
  return pino({
    level: options.level,
    base: { service: options.service },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: [...REDACTED_PATHS], censor: '[REDACTED]' },
    formatters: { level: (label) => ({ level: label }) },
  });
}
