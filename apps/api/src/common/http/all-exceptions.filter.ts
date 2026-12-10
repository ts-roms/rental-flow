import {
  Catch,
  HttpException,
  HttpStatus,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { ErrorCodes, type ApiErrorBody, type ApiErrorDetail } from '@rentflow/types';
import type { Response } from 'express';
import { ZodError } from 'zod';
import { AppLogger } from '../logging/app-logger.js';
import { AppException } from './app.exception.js';
import { currentRequestContext } from './request-context.js';

const CODE_BY_STATUS: Record<number, string> = {
  400: ErrorCodes.BAD_REQUEST,
  401: ErrorCodes.UNAUTHENTICATED,
  403: ErrorCodes.FORBIDDEN,
  404: ErrorCodes.NOT_FOUND,
  409: ErrorCodes.CONFLICT,
  422: ErrorCodes.VALIDATION_FAILED,
  429: ErrorCodes.RATE_LIMITED,
  503: ErrorCodes.SERVICE_UNAVAILABLE,
};

function codeForStatus(status: number): string {
  return (
    CODE_BY_STATUS[status] ?? (status >= 500 ? ErrorCodes.INTERNAL_ERROR : ErrorCodes.BAD_REQUEST)
  );
}

function httpExceptionMessage(exception: HttpException): string {
  const response = exception.getResponse();
  if (typeof response === 'string') return response;
  const message = (response as { message?: unknown }).message;
  if (Array.isArray(message)) return message.join('; ');
  return typeof message === 'string' ? message : exception.message;
}

export function zodIssuesToDetails(error: ZodError): ApiErrorDetail[] {
  return error.issues.map((issue) => ({
    path: issue.path.join('.'),
    code: issue.code,
    message: issue.message,
  }));
}

/**
 * A broken rule of the billing domain (BillingError in @rentflow/database).
 * Recognised by shape, so the HTTP layer does not import the persistence package.
 */
type BillingCode =
  'NOT_FOUND' | 'VALIDATION_FAILED' | 'INVALID_STATE' | 'PLAN_LIMIT_REACHED' | 'CONFLICT';
interface BillingRuleError extends Error {
  code: BillingCode;
  path?: string;
}

const BILLING_STATUS: Record<BillingCode, number> = {
  NOT_FOUND: HttpStatus.NOT_FOUND,
  VALIDATION_FAILED: HttpStatus.UNPROCESSABLE_ENTITY,
  INVALID_STATE: HttpStatus.CONFLICT,
  PLAN_LIMIT_REACHED: HttpStatus.CONFLICT,
  CONFLICT: HttpStatus.CONFLICT,
};

function isBillingError(value: unknown): value is BillingRuleError {
  if (!(value instanceof Error) || value.name !== 'BillingError') return false;
  const code: unknown = (value as Partial<BillingRuleError>).code;
  return typeof code === 'string' && code in BILLING_STATUS;
}

/** Prisma P2028 raised before the transaction began: the pool was exhausted. */
function isDatabaseBusy(value: unknown): boolean {
  return (
    value instanceof Error &&
    (value as { code?: unknown }).code === 'P2028' &&
    value.message.includes('Unable to start a transaction')
  );
}

/**
 * Maps any thrown value to an HTTP status and the standard error envelope.
 * Unknown errors become a generic 500: internal messages never reach clients.
 */
export function toErrorResponse(
  exception: unknown,
  requestId?: string,
): { status: number; body: ApiErrorBody } {
  let status: number = HttpStatus.INTERNAL_SERVER_ERROR;
  let code: string = ErrorCodes.INTERNAL_ERROR;
  let message = 'An unexpected error occurred.';
  let details: ApiErrorDetail[] | undefined;

  if (exception instanceof AppException) {
    status = exception.status;
    code = exception.code;
    message = exception.message;
    details = exception.details ? [...exception.details] : undefined;
  } else if (isBillingError(exception)) {
    // A broken rule of the billing domain, raised below the HTTP layer.
    status = BILLING_STATUS[exception.code];
    code = exception.code;
    message = exception.message;
    details = exception.path ? [{ path: exception.path, message: exception.message }] : undefined;
    if (exception.path) message = 'The request is invalid.';
  } else if (exception instanceof ZodError) {
    status = HttpStatus.UNPROCESSABLE_ENTITY;
    code = ErrorCodes.VALIDATION_FAILED;
    message = 'The request is invalid.';
    details = zodIssuesToDetails(exception);
  } else if (isDatabaseBusy(exception)) {
    // No database connection came free in time. The request did nothing and
    // can be sent again; this is load, not a fault in the request.
    status = HttpStatus.SERVICE_UNAVAILABLE;
    code = ErrorCodes.SERVICE_UNAVAILABLE;
    message = 'The service is busy right now. Try again in a moment.';
  } else if (exception instanceof HttpException) {
    status = exception.getStatus();
    code = codeForStatus(status);
    // Framework 5xx messages can describe internals; keep them generic.
    if (status < 500) message = httpExceptionMessage(exception);
  }

  return {
    status,
    body: {
      error: {
        code,
        message,
        ...(details && details.length > 0 ? { details } : {}),
        ...(requestId ? { requestId } : {}),
      },
    },
  };
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: AppLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const { status, body } = toErrorResponse(exception, currentRequestContext()?.requestId);

    if (status >= 500) {
      this.logger.error(
        exception instanceof Error ? exception : new Error(String(exception)),
        AllExceptionsFilter.name,
      );
    }

    response.status(status).json(body);
  }
}
