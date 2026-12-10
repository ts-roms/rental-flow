import { AuthErrorCodes } from '@rentflow/types';
import type { NextFunction, Request, Response } from 'express';
import { toErrorResponse } from '../http/all-exceptions.filter.js';
import { AppException } from '../http/app.exception.js';
import { currentRequestContext } from '../http/request-context.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Refuses state-changing requests sent by a page on an origin we do not serve.
 *
 * Browsers always attach `Origin` to cross-site POST/PUT/PATCH/DELETE, so this
 * stops cross-site request forgery against endpoints that have no session yet
 * (sign-in, registration, password reset). Requests without an Origin header
 * come from non-browser clients, which cannot be tricked into carrying a
 * victim's cookies.
 */
export function originCheckMiddleware(allowedOrigins: readonly string[]) {
  const allowed = new Set(allowedOrigins.map((origin) => origin.replace(/\/+$/, '')));
  return (req: Request, res: Response, next: NextFunction): void => {
    const origin = req.headers.origin;
    if (SAFE_METHODS.has(req.method) || origin === undefined || allowed.has(origin)) {
      next();
      return;
    }
    const { status, body } = toErrorResponse(
      new AppException(
        403,
        AuthErrorCodes.ORIGIN_NOT_ALLOWED,
        'Requests from this origin are not allowed.',
      ),
      currentRequestContext()?.requestId,
    );
    res.status(status).json(body);
  };
}
