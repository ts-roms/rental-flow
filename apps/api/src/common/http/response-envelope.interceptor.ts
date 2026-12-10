import {
  Injectable,
  StreamableFile,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { ApiSuccess } from '@rentflow/types';
import { map, type Observable } from 'rxjs';

/** Return this from a controller to attach `meta` (for example pagination). */
export class WithMeta<T, M extends object> {
  constructor(
    public readonly data: T,
    public readonly meta: M,
  ) {}
}

export function withMeta<T, M extends object>(data: T, meta: M): WithMeta<T, M> {
  return new WithMeta(data, meta);
}

export function toEnvelope(value: unknown): ApiSuccess<unknown, object> {
  if (value instanceof WithMeta) return { data: value.data, meta: value.meta };
  return { data: value ?? null };
}

/** Wraps every successful JSON response in `{ data, meta? }`. */
@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next
      .handle()
      .pipe(map((value: unknown) => (value instanceof StreamableFile ? value : toEnvelope(value))));
  }
}
