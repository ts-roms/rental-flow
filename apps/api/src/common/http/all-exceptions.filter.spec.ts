import { BadGatewayException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { toErrorResponse } from './all-exceptions.filter.js';
import { AppException } from './app.exception.js';

describe('toErrorResponse', () => {
  it('maps AppException to its status, code, message, and details', () => {
    const { status, body } = toErrorResponse(
      new AppException(409, 'BOOKING_CONFLICT', 'That slot is taken.', [
        { path: 'startsAt', message: 'overlaps another booking' },
      ]),
      'req-12345678',
    );
    expect(status).toBe(409);
    expect(body).toEqual({
      error: {
        code: 'BOOKING_CONFLICT',
        message: 'That slot is taken.',
        details: [{ path: 'startsAt', message: 'overlaps another booking' }],
        requestId: 'req-12345678',
      },
    });
  });

  it('maps ZodError to 422 with field-level details', () => {
    const result = z
      .object({ email: z.email(), profile: z.object({ age: z.number().min(18) }) })
      .safeParse({ email: 'nope', profile: { age: 3 } });
    expect(result.success).toBe(false);

    const { status, body } = toErrorResponse(result.error);
    expect(status).toBe(422);
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.details?.map((detail) => detail.path)).toEqual(['email', 'profile.age']);
  });

  it.each([
    [new NotFoundException('No such booking'), 404, 'NOT_FOUND', 'No such booking'],
    [new ForbiddenException(), 403, 'FORBIDDEN', 'Forbidden'],
  ])('maps framework 4xx exceptions (%#)', (exception, status, code, message) => {
    const response = toErrorResponse(exception);
    expect(response.status).toBe(status);
    expect(response.body.error).toMatchObject({ code, message });
  });

  it('hides the message of framework 5xx exceptions', () => {
    const { status, body } = toErrorResponse(new BadGatewayException('upstream 10.0.0.7 refused'));
    expect(status).toBe(502);
    expect(body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(body)).not.toContain('10.0.0.7');
  });

  it('never leaks the message of an unknown error', () => {
    const { status, body } = toErrorResponse(
      new Error('connect ECONNREFUSED postgresql://rentflow_app:hunter2@db:5432'),
    );
    expect(status).toBe(500);
    expect(body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
    });
  });

  it('handles non-Error throwables', () => {
    expect(toErrorResponse('boom').status).toBe(500);
    expect(toErrorResponse(undefined).body.error.code).toBe('INTERNAL_ERROR');
  });

  it('answers 503, not 500, when no database connection came free in time', () => {
    const busy = Object.assign(
      new Error('Transaction API error: Unable to start a transaction in the given time.'),
      { code: 'P2028' },
    );
    const { status, body } = toErrorResponse(busy);
    expect(status).toBe(503);
    expect(body.error.code).toBe('SERVICE_UNAVAILABLE');
    // A transaction that started and then timed out may have done work: still a 500.
    const expired = Object.assign(new Error('Transaction already closed: expired'), {
      code: 'P2028',
    });
    expect(toErrorResponse(expired).status).toBe(500);
  });
});
