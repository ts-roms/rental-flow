import type { Logger } from '@rentflow/config/logger';
import {
  billingNotices,
  raiseBillingNotifications,
  runBillingCycle,
  type PrismaClient,
} from '@rentflow/database';
import { BILLING_JOBS, type BillingCycleResult, type SendMailJob } from '@rentflow/types';

export interface BillingJob {
  id?: string;
  name: string;
}

/** Queues one email for delivery by the mail worker. */
export type EnqueueMail = (mail: SendMailJob) => Promise<unknown>;

/**
 * Handles jobs on the `billing` queue. The cycle is safe to repeat, so a job
 * that fails part-way and retries cannot renew or invoice anything twice.
 */
export async function processBillingJob(
  job: BillingJob,
  db: PrismaClient,
  enqueueMail: EnqueueMail,
  logger: Logger,
  now: Date = new Date(),
): Promise<BillingCycleResult> {
  if (job.name !== BILLING_JOBS.cycle) throw new Error(`Unknown billing job "${job.name}"`);

  const { result, events } = await runBillingCycle(db, now);
  for (const notice of await billingNotices(db, events)) {
    // A notice that cannot be queued must not undo billing that already happened.
    await enqueueMail(notice).catch((error: unknown) => {
      logger.error({ jobId: job.id, err: error }, 'could not queue billing notice');
    });
  }
  // Overdue payments and ended subscriptions go through the notification engine.
  await raiseBillingNotifications(db, events, now).catch((error: unknown) => {
    logger.error({ jobId: job.id, err: error }, 'could not write billing notifications');
  });
  const changed = Object.values(result).some((count) => count > 0);
  logger[changed ? 'info' : 'debug']({ jobId: job.id, ...result }, 'billing cycle');
  return result;
}
