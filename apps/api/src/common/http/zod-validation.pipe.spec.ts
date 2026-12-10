import { paginationQuerySchema } from '@rentflow/validation';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppException } from './app.exception.js';
import { ZodValidationPipe } from './zod-validation.pipe.js';

describe('ZodValidationPipe', () => {
  it('returns the parsed, coerced value', () => {
    const pipe = new ZodValidationPipe(paginationQuerySchema);
    expect(pipe.transform({ page: '2' })).toEqual({ page: 2, pageSize: 20 });
  });

  it('strips fields the schema does not declare', () => {
    const pipe = new ZodValidationPipe(z.object({ name: z.string() }));
    expect(pipe.transform({ name: 'Court 1', tenantId: 'someone-else', isAdmin: true })).toEqual({
      name: 'Court 1',
    });
  });

  it('throws a 422 AppException with one detail per issue', () => {
    const pipe = new ZodValidationPipe(
      z.object({ name: z.string().min(1), qty: z.number().int() }),
    );
    let caught: unknown;
    try {
      pipe.transform({ name: '', qty: 1.5 });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AppException);
    const exception = caught as AppException;
    expect(exception.status).toBe(422);
    expect(exception.code).toBe('VALIDATION_FAILED');
    expect(exception.details?.map((detail) => detail.path)).toEqual(['name', 'qty']);
  });
});
