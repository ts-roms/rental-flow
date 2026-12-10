import type { Logger } from '@rentflow/config/logger';
import { expireBookingHolds, type PrismaClient } from '@rentflow/database';
import { BOOKING_JOBS } from '@rentflow/types';

export interface BookingJob {
  id?: string;
  name: string;
}

/**
 * Handles jobs on the `bookings` queue. Expiring holds is safe to repeat: a
 * booking that is already expired is not touched again.
 */
export async function processBookingJob(
  job: BookingJob,
  db: Pick<PrismaClient, '$queryRaw'>,
  logger: Logger,
  now: Date = new Date(),
): Promise<{ expired: number }> {
  if (job.name !== BOOKING_JOBS.expireHolds) throw new Error(`Unknown booking job "${job.name}"`);
  const expired = await expireBookingHolds(db as PrismaClient, now);
  logger[expired > 0 ? 'info' : 'debug']({ jobId: job.id, expired }, 'booking holds expired');
  return { expired };
}
