import type { ApiErrorDetail } from '@rentflow/types';

/** Raised for every non-2xx API response and for transport failures. */
export class ApiError extends Error {
  constructor(
    /** HTTP status, or 0 when the request never reached the server. */
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details: readonly ApiErrorDetail[] = [],
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
