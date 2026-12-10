import { Inject, Injectable } from '@nestjs/common';
import { notify, notifyBooking, type NotifyInput } from '@rentflow/database';
import type { NotificationEventKey } from '@rentflow/types';
import { ENV, type ApiEnv } from '../../../common/config/config.module.js';
import type { TenantTx } from '../../../common/database/tenant-db.service.js';
import { AppLogger } from '../../../common/logging/app-logger.js';

/**
 * Raises notification events from inside the transaction that made the change,
 * so a message exists exactly when the change does. Delivery is the worker's.
 *
 * A notification must never undo the thing it reports. Each one is written
 * behind a savepoint: if writing it fails, only the message is lost, and the
 * failure is logged.
 */
@Injectable()
export class Notifier {
  constructor(
    private readonly logger: AppLogger,
    @Inject(ENV) private readonly env: ApiEnv,
  ) {}

  raise(tx: TenantTx, input: NotifyInput): Promise<void> {
    return this.safely(tx, input.event, () => notify(tx, input));
  }

  /** An event about a booking: its customer, or the staff of its branch. */
  booking(
    tx: TenantTx,
    tenantId: string,
    bookingId: string,
    event: NotificationEventKey,
    extra: Readonly<Record<string, string>> = {},
    options: { occurrence?: string } = {},
  ): Promise<void> {
    return this.safely(tx, event, () =>
      notifyBooking(tx, tenantId, bookingId, event, extra, options),
    );
  }

  private async safely(tx: TenantTx, event: string, work: () => Promise<unknown>): Promise<void> {
    await tx.$executeRaw`SAVEPOINT notification`;
    try {
      await work();
      await tx.$executeRaw`RELEASE SAVEPOINT notification`;
    } catch (error) {
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT notification`;
      // In tests a lost message is a bug to see, not to log.
      if (this.env.NODE_ENV === 'test') throw error;
      this.logger.error(
        `Could not write the "${event}" notification: ${error instanceof Error ? error.message : String(error)}`,
        Notifier.name,
      );
    }
  }
}
