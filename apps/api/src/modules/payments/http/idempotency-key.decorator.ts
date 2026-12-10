import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { ErrorCodes, PaymentErrorCodes } from '@rentflow/types';
import { idempotencyKeySchema } from '@rentflow/validation';
import type { Request } from 'express';
import { AppException } from '../../../common/http/app.exception.js';

export const IDEMPOTENCY_HEADER = 'idempotency-key';

/**
 * The `Idempotency-Key` header of a money-moving request. The request is
 * refused without one: a retry after a dropped connection must never take or
 * return money twice.
 */
export const IdempotencyKey = createParamDecorator((_: unknown, context: ExecutionContext) => {
  const raw = context.switchToHttp().getRequest<Request>().headers[IDEMPOTENCY_HEADER];
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new AppException(
      400,
      PaymentErrorCodes.IDEMPOTENCY_KEY_REQUIRED,
      'Send an Idempotency-Key header with this request.',
    );
  }
  const parsed = idempotencyKeySchema.safeParse(raw);
  if (!parsed.success) {
    throw new AppException(422, ErrorCodes.VALIDATION_FAILED, 'The Idempotency-Key is not valid.', [
      { path: 'Idempotency-Key', message: parsed.error.issues[0]?.message ?? 'Invalid' },
    ]);
  }
  return parsed.data;
});
