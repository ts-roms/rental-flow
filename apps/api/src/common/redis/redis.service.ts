import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Redis } from 'ioredis';
import { ENV, type ApiEnv } from '../config/config.module.js';
import { AppLogger } from '../logging/app-logger.js';

const INITIAL_CONNECT_WAIT_MS = 2_000;

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  readonly client: Redis;

  constructor(@Inject(ENV) env: ApiEnv, logger: AppLogger) {
    this.client = new Redis(env.REDIS_URL, {
      // Fail commands quickly while Redis is unreachable instead of queueing
      // them; ioredis keeps reconnecting in the background.
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    });
    // Without a listener, connection errors would be thrown as unhandled events.
    this.client.on('error', (error: Error) => {
      logger.warn(`Redis connection error: ${error.message}`, RedisService.name);
    });
  }

  /**
   * Waits briefly for the first connection so the API is ready as soon as it
   * starts listening. If Redis is unreachable the API still boots; readiness
   * reports it as down and ioredis keeps reconnecting.
   */
  async onModuleInit(): Promise<void> {
    if (this.client.status === 'ready') return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, INITIAL_CONNECT_WAIT_MS);
      this.client.once('ready', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  async ping(): Promise<void> {
    await this.client.ping();
  }

  onModuleDestroy(): void {
    this.client.disconnect();
  }
}
