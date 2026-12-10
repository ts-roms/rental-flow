import type { ApiErrorDetail, ErrorCode } from '@rentflow/types';

/**
 * An expected failure with a stable error code. Application and domain code
 * throw this; the global filter turns it into the error envelope.
 */
export class AppException extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode | (string & {}),
    message: string,
    public readonly details?: readonly ApiErrorDetail[],
  ) {
    super(message);
    this.name = 'AppException';
  }
}
