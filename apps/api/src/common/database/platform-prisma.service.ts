import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { createPrismaClient, type PrismaClient } from '@rentflow/database';
import { ENV, type ApiEnv } from '../config/config.module.js';

/**
 * Prisma client connected as `rentflow_platform`, which bypasses row-level
 * security. It exists for work that has no single tenant by nature:
 *
 *   - identity: users, sessions, tokens, sign-in across tenants
 *   - creating a tenant during registration
 *   - platform administration
 *
 * Business modules must never inject this. They use TenantDb, where the
 * database itself enforces tenant isolation.
 */
@Injectable()
export class PlatformPrismaService implements OnModuleDestroy {
  readonly client: PrismaClient;

  constructor(@Inject(ENV) env: ApiEnv) {
    this.client = createPrismaClient(env.DATABASE_PLATFORM_URL);
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.$disconnect();
  }
}
