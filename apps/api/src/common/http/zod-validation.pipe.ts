import type { PipeTransform } from '@nestjs/common';
import { ErrorCodes } from '@rentflow/types';
import type { z } from 'zod';
import { zodIssuesToDetails } from './all-exceptions.filter.js';
import { AppException } from './app.exception.js';

/**
 * Validates and transforms a request part with a shared Zod schema:
 *
 *   @Body(new ZodValidationPipe(createBookingSchema)) body: CreateBooking
 *
 * Unknown keys are stripped by Zod's default object behaviour, so handlers
 * only ever see declared fields.
 */
export class ZodValidationPipe<S extends z.ZodType> implements PipeTransform<unknown, z.infer<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.infer<S> {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new AppException(
        422,
        ErrorCodes.VALIDATION_FAILED,
        'The request is invalid.',
        zodIssuesToDetails(result.error),
      );
    }
    return result.data;
  }
}
