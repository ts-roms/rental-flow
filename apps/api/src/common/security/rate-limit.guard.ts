import { createHash } from 'node:crypto';
import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCodes } from '@rentflow/types';
import type { Request, Response } from 'express';
import { AppException } from '../http/app.exception.js';
import { currentRequestContext } from '../http/request-context.js';
import { AppLogger } from '../logging/app-logger.js';
import { RedisService } from '../redis/redis.service.js';
import { RATE_LIMITS, type RateLimitRule } from './decorators.js';

export const RATE_LIMIT_KEY_PREFIX = 'rl:';

function identity(rule: RateLimitRule, request: Request): string {
  const ip = request.ip ?? 'unknown';
  switch (rule.by) {
    case 'ip':
      return ip;
    case 'ip+email': {
      const email = (request.body as { email?: unknown } | undefined)?.email;
      return `${ip}|${typeof email === 'string' ? email.trim().toLowerCase() : ''}`;
    }
    case 'user':
      return currentRequestContext()?.principal?.userId ?? ip;
  }
}

/**
 * Fixed-window rate limiting backed by Redis, declared per route with
 * @RateLimit(). Runs after authentication so that `by: 'user'` has a principal.
 *
 * If Redis cannot be reached the request is refused. These limits protect
 * sign-in and token endpoints, where failing open would remove the protection
 * exactly when the system is under stress.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly redis: RedisService,
    private readonly logger: AppLogger,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rules = this.reflector.get<RateLimitRule[] | undefined>(
      RATE_LIMITS,
      context.getHandler(),
    );
    if (!rules || rules.length === 0) return true;

    const http = context.switchToHttp();
    const request = http.getRequest<Request>();

    for (const rule of rules) {
      // Hashed so that email addresses and IPs are not stored in Redis keys.
      const digest = createHash('sha256')
        .update(identity(rule, request))
        .digest('hex')
        .slice(0, 32);
      const key = `${RATE_LIMIT_KEY_PREFIX}${rule.name}:${digest}`;

      let count: number;
      let ttl: number;
      try {
        const results = await this.redis.client
          .multi()
          .incr(key)
          .expire(key, rule.windowSeconds, 'NX')
          .ttl(key)
          .exec();
        count = Number(results?.[0]?.[1]);
        ttl = Number(results?.[2]?.[1]);
        if (!Number.isFinite(count)) throw new Error('unexpected Redis reply');
      } catch (error) {
        this.logger.error(
          `Rate limiter unavailable: ${error instanceof Error ? error.message : String(error)}`,
          RateLimitGuard.name,
        );
        throw new AppException(
          503,
          ErrorCodes.SERVICE_UNAVAILABLE,
          'The service is temporarily unavailable. Try again shortly.',
        );
      }

      if (count > rule.limit) {
        const retryAfter = ttl > 0 ? ttl : rule.windowSeconds;
        http.getResponse<Response>().setHeader('Retry-After', String(retryAfter));
        throw new AppException(
          429,
          ErrorCodes.RATE_LIMITED,
          'Too many attempts. Wait a moment and try again.',
        );
      }
    }
    return true;
  }
}
