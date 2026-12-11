import { loadRootEnvFile, parseEnv, workerEnvSchema } from '@rentflow/config/env';
import { createLogger } from '@rentflow/config/logger';
import { redisConnectionFromUrl } from '@rentflow/config/redis';
import {
  createPrismaClient,
  licenceStanding,
  loadLicence,
  setEntitlementSource,
} from '@rentflow/database';
import {
  BILLING_JOBS,
  BOOKING_JOBS,
  MAIL_JOBS,
  MAINTENANCE_JOBS,
  NOTIFICATION_JOBS,
  QUEUES,
  SYSTEM_JOBS,
  type SendMailJob,
} from '@rentflow/types';
import { Queue, Worker } from 'bullmq';
import { createTransport } from 'nodemailer';
import { processBillingJob } from './processors/billing.processor.js';
import { processBookingJob } from './processors/bookings.processor.js';
import { processMailJob } from './processors/mail.processor.js';
import { processMaintenanceJob } from './processors/maintenance.processor.js';
import { processNotificationJob, smsSender } from './processors/notifications.processor.js';
import { processSystemJob } from './processors/system.processor.js';

const HEARTBEAT_INTERVAL_MS = 60_000;
const BILLING_INTERVAL_MS = 60 * 60_000;
const HOLD_SWEEP_INTERVAL_MS = 60_000;
const DISPATCH_INTERVAL_MS = 15_000;
const REMINDER_INTERVAL_MS = 5 * 60_000;
const MAINTENANCE_INTERVAL_MS = 60 * 60_000;
const CLEANUP_INTERVAL_MS = 24 * 60 * 60_000;
const LICENCE_REFRESH_INTERVAL_MS = 60_000;

async function main(): Promise<void> {
  loadRootEnvFile();
  const env = parseEnv(workerEnvSchema);
  const logger = createLogger({ service: 'worker', level: env.LOG_LEVEL });
  const connection = redisConnectionFromUrl(env.REDIS_URL);

  // Jobs that span every tenant use the platform role.
  const db = createPrismaClient(env.DATABASE_PLATFORM_URL);

  // On a customer's own server the licence, not a subscription, decides what
  // the business is entitled to (here: its own notification wording). The API
  // owns the licence; the worker only reads it.
  const onPremises = env.DEPLOYMENT_MODE === 'onprem';
  let licenceTimer: NodeJS.Timeout | undefined;
  if (onPremises) {
    let licence = await loadLicence(db, env.NODE_ENV);
    setEntitlementSource(() => licenceStanding(licence, new Date()).grant);
    licenceTimer = setInterval(() => {
      loadLicence(db, env.NODE_ENV)
        .then((loaded) => {
          licence = loaded;
        })
        .catch((error: unknown) => {
          logger.warn({ err: error }, 'could not re-read the licence');
        });
    }, LICENCE_REFRESH_INTERVAL_MS);
    licenceTimer.unref();
    logger.info({ licence: licenceStanding(licence, new Date()).state }, 'on-premises mode');
  }

  const systemQueue = new Queue(QUEUES.system, { connection });
  // Without a listener BullMQ prints connection errors as raw, unstructured text.
  systemQueue.on('error', (error) => {
    logger.error({ queue: QUEUES.system, err: error }, 'queue error');
  });
  // A repeating heartbeat proves end to end that scheduling, Redis, and
  // processing work. Upserting keeps exactly one schedule across restarts.
  await systemQueue.upsertJobScheduler(
    SYSTEM_JOBS.heartbeat,
    { every: HEARTBEAT_INTERVAL_MS },
    { name: SYSTEM_JOBS.heartbeat, opts: { removeOnComplete: 10, removeOnFail: 100 } },
  );

  await systemQueue.upsertJobScheduler(
    SYSTEM_JOBS.cleanup,
    { every: CLEANUP_INTERVAL_MS },
    { name: SYSTEM_JOBS.cleanup, opts: { attempts: 2, removeOnComplete: 10, removeOnFail: 50 } },
  );

  const systemWorker = new Worker(QUEUES.system, (job) => processSystemJob(job, logger, db), {
    connection,
  });
  systemWorker.on('failed', (job, error) => {
    logger.error(
      { queue: QUEUES.system, jobId: job?.id, jobName: job?.name, err: error },
      'job failed',
    );
  });
  systemWorker.on('error', (error) => {
    logger.error({ queue: QUEUES.system, err: error }, 'worker error');
  });

  const transport = createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD ?? '' } } : {}),
  });
  const mailWorker = new Worker<SendMailJob>(
    QUEUES.mail,
    (job) => processMailJob(job, transport, env.MAIL_FROM),
    { connection, concurrency: 5 },
  );
  mailWorker.on('completed', (job) => {
    // The recipient and subject are personal data; log only the job.
    logger.info({ queue: QUEUES.mail, jobId: job.id }, 'email sent');
  });
  mailWorker.on('failed', (job, error) => {
    logger.error(
      { queue: QUEUES.mail, jobId: job?.id, attempt: job?.attemptsMade, err: error },
      'email failed',
    );
  });
  mailWorker.on('error', (error) => {
    logger.error({ queue: QUEUES.mail, err: error }, 'worker error');
  });

  // Billing: one repeating job moves every subscription to where the calendar
  // says it should be, and queues the emails that follow from it.
  const mailQueue = new Queue<SendMailJob>(QUEUES.mail, {
    connection,
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: { age: 24 * 60 * 60, count: 1_000 },
      removeOnFail: { age: 7 * 24 * 60 * 60 },
    },
  });
  const billingQueue = new Queue(QUEUES.billing, { connection });
  for (const [name, queue] of [
    [QUEUES.mail, mailQueue],
    [QUEUES.billing, billingQueue],
  ] as const) {
    queue.on('error', (error) => logger.error({ queue: name, err: error }, 'queue error'));
  }
  if (onPremises) {
    // No subscriptions to renew, invoice or expire: the licence decides. Remove
    // a schedule left behind by an earlier run in the other mode.
    await billingQueue.removeJobScheduler(BILLING_JOBS.cycle);
  } else {
    await billingQueue.upsertJobScheduler(
      BILLING_JOBS.cycle,
      { every: BILLING_INTERVAL_MS },
      {
        name: BILLING_JOBS.cycle,
        opts: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 60_000 },
          removeOnComplete: 50,
          removeOnFail: 200,
        },
      },
    );
  }
  const billingWorker = new Worker(
    QUEUES.billing,
    (job) => processBillingJob(job, db, (mail) => mailQueue.add(MAIL_JOBS.send, mail), logger),
    // One at a time: a second cycle would only wait on the first one's locks.
    { connection, concurrency: 1 },
  );
  billingWorker.on('failed', (job, error) => {
    logger.error({ queue: QUEUES.billing, jobId: job?.id, err: error }, 'job failed');
  });
  billingWorker.on('error', (error) => {
    logger.error({ queue: QUEUES.billing, err: error }, 'worker error');
  });

  // Bookings: holds that were never confirmed give their units back. The API
  // also does this before it reads availability, so this job is for tidiness
  // and for tenants nobody is looking at.
  const bookingsQueue = new Queue(QUEUES.bookings, { connection });
  bookingsQueue.on('error', (error) =>
    logger.error({ queue: QUEUES.bookings, err: error }, 'queue error'),
  );
  await bookingsQueue.upsertJobScheduler(
    BOOKING_JOBS.expireHolds,
    { every: HOLD_SWEEP_INTERVAL_MS },
    {
      name: BOOKING_JOBS.expireHolds,
      opts: { attempts: 2, removeOnComplete: 20, removeOnFail: 100 },
    },
  );
  const bookingsWorker = new Worker(QUEUES.bookings, (job) => processBookingJob(job, db, logger), {
    connection,
    concurrency: 1,
  });
  bookingsWorker.on('failed', (job, error) => {
    logger.error({ queue: QUEUES.bookings, jobId: job?.id, err: error }, 'job failed');
  });
  bookingsWorker.on('error', (error) => {
    logger.error({ queue: QUEUES.bookings, err: error }, 'worker error');
  });

  // Notifications: messages are written by the API (and by the reminder job
  // below) into the database; this queue only decides when to look. Delivery
  // attempts, retries and failures are recorded on the message itself.
  const notificationsQueue = new Queue(QUEUES.notifications, { connection });
  notificationsQueue.on('error', (error) =>
    logger.error({ queue: QUEUES.notifications, err: error }, 'queue error'),
  );
  await notificationsQueue.upsertJobScheduler(
    NOTIFICATION_JOBS.dispatch,
    { every: DISPATCH_INTERVAL_MS },
    { name: NOTIFICATION_JOBS.dispatch, opts: { removeOnComplete: 20, removeOnFail: 100 } },
  );
  await notificationsQueue.upsertJobScheduler(
    NOTIFICATION_JOBS.reminders,
    { every: REMINDER_INTERVAL_MS },
    {
      name: NOTIFICATION_JOBS.reminders,
      opts: { attempts: 2, removeOnComplete: 20, removeOnFail: 100 },
    },
  );
  const senders = {
    email: async (mail: SendMailJob) => {
      const info = await transport.sendMail({ from: env.MAIL_FROM, ...mail });
      return `accepted ${info.messageId ?? ''}`.trim();
    },
    sms: smsSender(env.SMS_PROVIDER, logger),
  };
  const notificationsWorker = new Worker(
    QUEUES.notifications,
    (job) => processNotificationJob(job, { db, senders, logger, appUrl: env.APP_URL }),
    // One at a time: messages are claimed in batches, and one batch is plenty.
    { connection, concurrency: 1 },
  );
  notificationsWorker.on('failed', (job, error) => {
    logger.error({ queue: QUEUES.notifications, jobId: job?.id, err: error }, 'job failed');
  });
  notificationsWorker.on('error', (error) => {
    logger.error({ queue: QUEUES.notifications, err: error }, 'worker error');
  });

  // Maintenance: preventive schedules that are coming due get their work order.
  const maintenanceQueue = new Queue(QUEUES.maintenance, { connection });
  maintenanceQueue.on('error', (error) =>
    logger.error({ queue: QUEUES.maintenance, err: error }, 'queue error'),
  );
  await maintenanceQueue.upsertJobScheduler(
    MAINTENANCE_JOBS.raiseDue,
    { every: MAINTENANCE_INTERVAL_MS },
    {
      name: MAINTENANCE_JOBS.raiseDue,
      opts: { attempts: 2, removeOnComplete: 20, removeOnFail: 100 },
    },
  );
  const maintenanceWorker = new Worker(
    QUEUES.maintenance,
    (job) => processMaintenanceJob(job, db, logger),
    { connection, concurrency: 1 },
  );
  maintenanceWorker.on('failed', (job, error) => {
    logger.error({ queue: QUEUES.maintenance, jobId: job?.id, err: error }, 'job failed');
  });
  maintenanceWorker.on('error', (error) => {
    logger.error({ queue: QUEUES.maintenance, err: error }, 'worker error');
  });

  await Promise.all([
    systemWorker.waitUntilReady(),
    notificationsWorker.waitUntilReady(),
    maintenanceWorker.waitUntilReady(),
    bookingsWorker.waitUntilReady(),
    mailWorker.waitUntilReady(),
    billingWorker.waitUntilReady(),
  ]);
  logger.info({ queues: Object.values(QUEUES) }, 'worker started');

  let stopping = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'worker stopping');
    // close() waits for in-flight jobs to finish.
    await Promise.all([
      systemWorker.close(),
      mailWorker.close(),
      billingWorker.close(),
      bookingsWorker.close(),
      notificationsWorker.close(),
      maintenanceWorker.close(),
    ]);
    transport.close();
    await Promise.all([
      systemQueue.close(),
      mailQueue.close(),
      billingQueue.close(),
      bookingsQueue.close(),
      notificationsQueue.close(),
      maintenanceQueue.close(),
    ]);
    await db.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  process.exit(1);
});
