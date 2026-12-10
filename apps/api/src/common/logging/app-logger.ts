import { Inject, Injectable, type LoggerService } from '@nestjs/common';
import { createLogger, type Logger } from '@rentflow/config/logger';
import { ENV, type ApiEnv } from '../config/config.module.js';
import { currentRequestContext } from '../http/request-context.js';

type Level = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace';

/**
 * NestJS logger backed by pino. Every line is structured JSON and carries the
 * current request ID when one exists.
 */
@Injectable()
export class AppLogger implements LoggerService {
  readonly pino: Logger;

  constructor(@Inject(ENV) env: ApiEnv) {
    this.pino = createLogger({ service: 'api', level: env.LOG_LEVEL });
  }

  log(message: unknown, ...optional: unknown[]): void {
    this.write('info', message, optional);
  }

  error(message: unknown, ...optional: unknown[]): void {
    this.write('error', message, optional);
  }

  warn(message: unknown, ...optional: unknown[]): void {
    this.write('warn', message, optional);
  }

  debug(message: unknown, ...optional: unknown[]): void {
    this.write('debug', message, optional);
  }

  verbose(message: unknown, ...optional: unknown[]): void {
    this.write('trace', message, optional);
  }

  fatal(message: unknown, ...optional: unknown[]): void {
    this.write('fatal', message, optional);
  }

  private write(level: Level, message: unknown, optional: unknown[]): void {
    // Nest passes the context name as the last string argument, and for
    // `error` an optional stack trace before it.
    const strings = optional.filter((value): value is string => typeof value === 'string');
    const context = strings.at(-1);
    const stack = level === 'error' || level === 'fatal' ? strings.at(-2) : undefined;

    const bindings: Record<string, unknown> = { ...currentRequestContext(), context };
    if (stack) bindings.stack = stack;

    if (message instanceof Error) {
      this.pino[level]({ ...bindings, err: message }, message.message);
    } else if (typeof message === 'object' && message !== null) {
      this.pino[level]({ ...bindings, ...message });
    } else {
      this.pino[level](bindings, String(message));
    }
  }
}
