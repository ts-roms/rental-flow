import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AppLogger } from '../logging/app-logger.js';
import { runWithRequestContext, type RequestContext } from './request-context.js';

export const REQUEST_ID_HEADER = 'x-request-id';

/** An upstream request ID is trusted only if it is short and plain. */
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

const MAX_USER_AGENT_LENGTH = 300;

export function resolveRequestId(incoming: string | string[] | undefined): string {
  return typeof incoming === 'string' && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
}

/**
 * Assigns a request ID, opens the request context, and writes one access-log
 * line per request. Query strings are not logged: they can carry tokens.
 */
export function requestContextMiddleware(logger: AppLogger) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const context: RequestContext = {
      requestId: resolveRequestId(req.headers[REQUEST_ID_HEADER]),
      // `req.ip` honours the configured number of trusted proxy hops.
      ip: req.ip,
      userAgent: req.headers['user-agent']?.slice(0, MAX_USER_AGENT_LENGTH),
    };
    const startedAt = process.hrtime.bigint();
    res.setHeader('X-Request-Id', context.requestId);

    res.on('finish', () => {
      const path = req.originalUrl.split('?', 1)[0] ?? '';
      const entry = {
        requestId: context.requestId,
        method: req.method,
        path,
        status: res.statusCode,
        durationMs: Number((process.hrtime.bigint() - startedAt) / 1_000_000n),
        userId: context.principal?.userId,
        tenantId: context.principal?.tenantId ?? undefined,
      };
      // Probes are frequent; keep them out of the default log level.
      if (path.startsWith('/health/')) logger.pino.debug(entry, 'request');
      else logger.pino.info(entry, 'request');
    });

    runWithRequestContext(context, next);
  };
}
