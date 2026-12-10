import type { Logger } from '@rentflow/config/logger';
import {
  dispatchNotifications,
  queueReminders,
  type DispatchResult,
  type NotificationSenders,
  type PrismaClient,
  type ReminderResult,
} from '@rentflow/database';
import { NOTIFICATION_JOBS, type SmsMessage } from '@rentflow/types';

export interface NotificationJob {
  id?: string;
  name: string;
}

export interface NotificationJobContext {
  db: PrismaClient;
  senders: NotificationSenders;
  logger: Logger;
  appUrl?: string | undefined;
  now?: Date;
}

/** Most messages one dispatch job delivers; the next job takes the rest. */
const DISPATCH_BATCH = 100;

/**
 * Handles jobs on the `notifications` queue. Both jobs are safe to repeat: a
 * message is claimed before it is sent, and a reminder is written once.
 */
export async function processNotificationJob(
  job: NotificationJob,
  context: NotificationJobContext,
): Promise<DispatchResult | ReminderResult> {
  const { db, senders, logger } = context;
  const now = context.now ?? new Date();
  switch (job.name) {
    case NOTIFICATION_JOBS.dispatch: {
      const result = await dispatchNotifications(db, senders, {
        now,
        limit: DISPATCH_BATCH,
        ...(context.appUrl ? { appUrl: context.appUrl } : {}),
      });
      const worked = Object.values(result).some((count) => count > 0);
      // Counts only: who was written to, and what, is personal data.
      logger[worked ? 'info' : 'debug']({ jobId: job.id, ...result }, 'notifications dispatched');
      if (result.failed > 0) {
        logger.error({ jobId: job.id, failed: result.failed }, 'notifications given up on');
      }
      return result;
    }
    case NOTIFICATION_JOBS.reminders: {
      const result = await queueReminders(db, now);
      const worked = Object.values(result).some((count) => count > 0);
      logger[worked ? 'info' : 'debug']({ jobId: job.id, ...result }, 'reminders written');
      return result;
    }
    default:
      throw new Error(`Unknown notification job "${job.name}"`);
  }
}

/**
 * The text-message adapter for this installation. `none` sends nothing: such
 * messages are recorded as skipped. `log` is for development and writes only
 * that a message was sent, never to whom or what it said.
 */
export function smsSender(
  provider: 'none' | 'log',
  logger: Logger,
): ((message: SmsMessage) => Promise<string>) | null {
  if (provider === 'none') return null;
  return (message) => {
    logger.info({ length: message.text.length }, 'text message (log provider, not delivered)');
    return Promise.resolve('logged, not delivered');
  };
}
