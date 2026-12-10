import type { Logger } from '@rentflow/config/logger';
import { raiseDueWorkOrders, type PrismaClient } from '@rentflow/database';
import { MAINTENANCE_JOBS } from '@rentflow/types';

export interface MaintenanceJob {
  id?: string;
  name: string;
}

/**
 * Handles jobs on the `maintenance` queue. Raising due work is safe to repeat:
 * a schedule with a work order waiting is left alone.
 */
export async function processMaintenanceJob(
  job: MaintenanceJob,
  db: PrismaClient,
  logger: Logger,
  now: Date = new Date(),
): Promise<{ raised: number; failed: number }> {
  if (job.name !== MAINTENANCE_JOBS.raiseDue) {
    throw new Error(`Unknown maintenance job "${job.name}"`);
  }
  const result = await raiseDueWorkOrders(db, now);
  logger[result.raised > 0 ? 'info' : 'debug']({ jobId: job.id, ...result }, 'work orders raised');
  if (result.failed > 0) {
    logger.error({ jobId: job.id, failed: result.failed }, 'schedules could not be raised');
  }
  return result;
}
