import { Inject, Injectable } from '@nestjs/common';
import {
  ErrorCodes,
  type HealthCheckResult,
  type LivenessReport,
  type ReadinessReport,
} from '@rentflow/types';
import { AppException } from '../../../common/http/app.exception.js';
import { AppLogger } from '../../../common/logging/app-logger.js';

export const HEALTH_INDICATORS = Symbol('HEALTH_INDICATORS');

export interface HealthIndicator {
  name: string;
  /** Resolves when the dependency answers; rejects otherwise. */
  ping(): Promise<void>;
}

export const HEALTH_CHECK_TIMEOUT_MS = 2_000;

function withTimeout(promise: Promise<void>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

@Injectable()
export class HealthService {
  constructor(
    @Inject(HEALTH_INDICATORS) private readonly indicators: readonly HealthIndicator[],
    private readonly logger: AppLogger,
  ) {}

  liveness(): LivenessReport {
    return { status: 'ok', uptimeSeconds: Math.round(process.uptime()) };
  }

  /**
   * Checks every dependency. Returns the report when all are up; otherwise
   * throws 503 naming the failed dependencies. The underlying error is logged
   * but never returned, since it can contain hostnames or credentials.
   */
  async readiness(): Promise<ReadinessReport> {
    const entries = await Promise.all(
      this.indicators.map(async (indicator): Promise<[string, HealthCheckResult]> => {
        const startedAt = performance.now();
        try {
          await withTimeout(indicator.ping(), HEALTH_CHECK_TIMEOUT_MS);
          return [
            indicator.name,
            { status: 'up', latencyMs: Math.round(performance.now() - startedAt) },
          ];
        } catch (error) {
          this.logger.warn(
            `Health check "${indicator.name}" failed: ${error instanceof Error ? error.message : String(error)}`,
            HealthService.name,
          );
          return [indicator.name, { status: 'down' }];
        }
      }),
    );

    const failed = entries.filter(([, result]) => result.status === 'down');
    if (failed.length > 0) {
      throw new AppException(
        503,
        ErrorCodes.SERVICE_UNAVAILABLE,
        'One or more dependencies are unavailable.',
        failed.map(([name]) => ({ path: name, code: 'DOWN', message: `${name} is unavailable` })),
      );
    }

    return { status: 'ok', checks: Object.fromEntries(entries) };
  }
}
