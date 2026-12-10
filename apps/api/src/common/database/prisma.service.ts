import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { createPrismaClient, type PrismaClient } from '@rentflow/database';
import { ENV, type ApiEnv } from '../config/config.module.js';

/**
 * Prisma client connected as `rentflow_app`, the role for which PostgreSQL
 * row-level security is enforced. Repositories are the only consumers.
 */
@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly client: PrismaClient;

  constructor(@Inject(ENV) env: ApiEnv) {
    this.client = createPrismaClient(env.DATABASE_URL);
  }

  async ping(): Promise<void> {
    await this.client.$queryRaw`SELECT 1`;
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.$disconnect();
  }
}
