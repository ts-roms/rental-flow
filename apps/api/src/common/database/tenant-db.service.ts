import { Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import { AuthErrorCodes } from '@rentflow/types';
import { AppException } from '../http/app.exception.js';
import { currentRequestContext } from '../http/request-context.js';
import { PrismaService } from './prisma.service.js';

export type TenantTx = Prisma.TransactionClient;

export interface TenantRunOptions {
  /** For bulk work that needs longer than the default five seconds. */
  timeoutMs?: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The only way business code reaches tenant-owned tables.
 *
 * Every call runs in a transaction that first sets `app.tenant_id` with
 * transaction scope. PostgreSQL row-level security then limits every statement
 * in that transaction to the tenant's rows, whatever the query says. The
 * tenant comes from the authenticated session, never from request input.
 *
 * Repositories still filter by `tenantId` explicitly. That is the first layer;
 * row-level security is the layer that holds when a query forgets.
 */
/** How long a request waits for a database connection before giving up. */
const START_WAIT_MS = 10_000;

@Injectable()
export class TenantDb {
  constructor(private readonly prisma: PrismaService) {}

  /** Runs `work` for the tenant of the current request. */
  run<T>(
    work: (tx: TenantTx, tenantId: string) => Promise<T>,
    options: TenantRunOptions = {},
  ): Promise<T> {
    const tenantId = currentRequestContext()?.principal?.tenantId;
    if (!tenantId) {
      throw new AppException(
        403,
        AuthErrorCodes.NO_TENANT_CONTEXT,
        'No business is selected for this session.',
      );
    }
    return this.runAs(tenantId, work, options);
  }

  /**
   * Runs `work` for an explicit tenant. For code with no request, such as
   * background jobs. The caller is responsible for where the ID came from.
   */
  runAs<T>(
    tenantId: string,
    work: (tx: TenantTx, tenantId: string) => Promise<T>,
    options: TenantRunOptions = {},
  ): Promise<T> {
    if (!UUID.test(tenantId)) throw new Error('TenantDb: tenant ID is not a UUID');
    return this.prisma.client.$transaction(
      async (tx) => {
        // Third argument `true` = local to this transaction; it cannot leak to
        // the next user of the pooled connection.
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
        return work(tx, tenantId);
      },
      // Under a burst, wait for a free connection instead of failing after the
      // default two seconds; a request that still cannot start is answered 503.
      { maxWait: START_WAIT_MS, ...(options.timeoutMs ? { timeout: options.timeoutMs } : {}) },
    );
  }
}
