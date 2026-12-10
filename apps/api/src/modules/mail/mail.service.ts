import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { redisConnectionFromUrl } from '@rentflow/config/redis';
import { MAIL_JOBS, QUEUES, type SendMailJob } from '@rentflow/types';
import { Queue } from 'bullmq';
import { ENV, type ApiEnv } from '../../common/config/config.module.js';
import { AppLogger } from '../../common/logging/app-logger.js';

/**
 * Hands outgoing email to the worker through the `mail` queue. The API never
 * talks to an SMTP server, so a slow or failing mail provider cannot slow or
 * fail a request.
 */
@Injectable()
export class MailService implements OnModuleDestroy {
  private readonly queue: Queue<SendMailJob>;
  readonly appUrl: string;

  constructor(
    @Inject(ENV) env: ApiEnv,
    private readonly logger: AppLogger,
  ) {
    this.appUrl = env.APP_URL.replace(/\/+$/, '');
    this.queue = new Queue<SendMailJob>(QUEUES.mail, {
      // Fail fast when Redis is down instead of holding the request open.
      connection: { ...redisConnectionFromUrl(env.REDIS_URL), enableOfflineQueue: false },
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: 'exponential', delay: 5_000 },
        removeOnComplete: { age: 24 * 60 * 60, count: 1_000 },
        removeOnFail: { age: 7 * 24 * 60 * 60 },
      },
    });
    this.queue.on('error', (error) => {
      this.logger.warn(`Mail queue connection error: ${error.message}`, MailService.name);
    });
  }

  /** Absolute link into the web application, with the token in the query string. */
  link(path: string, token: string): string {
    return `${this.appUrl}${path}?token=${encodeURIComponent(token)}`;
  }

  /**
   * Queues a message. Returns false instead of throwing when the queue is
   * unavailable: the action that triggered the email has already happened, and
   * every email here can be requested again by the user.
   */
  async send(job: SendMailJob): Promise<boolean> {
    try {
      await this.queue.add(MAIL_JOBS.send, job);
      return true;
    } catch (error) {
      this.logger.error(
        `Could not queue email "${job.subject}": ${error instanceof Error ? error.message : String(error)}`,
        MailService.name,
      );
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue.close().catch(() => undefined);
  }
}
