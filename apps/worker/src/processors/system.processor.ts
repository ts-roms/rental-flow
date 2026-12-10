import type { Logger } from '@rentflow/config/logger';
import { cleanupExpired, type CleanupResult, type PrismaClient } from '@rentflow/database';
import { SYSTEM_JOBS } from '@rentflow/types';

export interface SystemJob {
  id?: string;
  name: string;
}

export interface HeartbeatResult {
  processedAt: string;
}

/**
 * Handles jobs on the `system` queue. An unknown job name is an error, so a
 * misrouted job fails visibly instead of being silently completed.
 */
export async function processSystemJob(
  job: SystemJob,
  logger: Logger,
  db?: PrismaClient,
): Promise<HeartbeatResult | CleanupResult> {
  switch (job.name) {
    case SYSTEM_JOBS.heartbeat: {
      const processedAt = new Date().toISOString();
      logger.debug({ jobId: job.id, processedAt }, 'heartbeat');
      return { processedAt };
    }
    case SYSTEM_JOBS.cleanup: {
      if (!db) throw new Error('The cleanup job needs a database connection');
      const result = await cleanupExpired(db);
      logger.info({ jobId: job.id, ...result }, 'expired records removed');
      return result;
    }
    default:
      throw new Error(`Unknown system job "${job.name}"`);
  }
}
