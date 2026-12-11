import { createPrismaClient, type PrismaClient } from '@rentflow/database';
import { Redis } from 'ioredis';
import { HOUR_MS } from './clock.js';

/** The key prefix the API's rate limiter writes (apps/api/src/common/security/rate-limit.guard.ts). */
const RATE_LIMIT_KEY_PREFIX = 'rl:';

/**
 * The few things the demo needs that the API has no way to do: what a platform
 * administrator does from /admin, what only the clock can do, and when a
 * record says it was made.
 *
 * It follows apps/e2e/support/platform.ts: the platform database role and
 * Redis, with the project's own environment. It never writes business records
 * (bookings, payments, ledger entries); those are made by the API. Every
 * change is limited to the demo business by its tenant id, and it never
 * touches the records the database keeps append-only (the ledger, deposit
 * movements, status history, the audit log).
 */
export class Platform {
  private readonly db: PrismaClient;

  constructor(
    databaseUrl: string,
    private readonly redisUrl: string,
  ) {
    this.db = createPrismaClient(databaseUrl);
  }

  close(): Promise<void> {
    return this.db.$disconnect();
  }

  // --- Before anything is created ------------------------------------------------------

  async slugExists(slug: string): Promise<boolean> {
    return (await this.db.tenant.count({ where: { slug } })) > 0;
  }

  /** Any of these sign-in addresses that are already taken. */
  async takenEmails(emails: readonly string[]): Promise<string[]> {
    const rows = await this.db.user.findMany({
      where: { email: { in: [...emails] } },
      select: { email: true },
    });
    return rows.map((row) => row.email);
  }

  /** Forgets every rate-limit counter, as `resetRateLimits` in the e2e support does. */
  async clearRateLimits(): Promise<void> {
    const redis = new Redis(this.redisUrl, { maxRetriesPerRequest: 1 });
    try {
      const keys = await redis.keys(`${RATE_LIMIT_KEY_PREFIX}*`);
      if (keys.length > 0) await redis.del(...keys);
    } finally {
      redis.disconnect();
    }
  }

  // --- What a platform administrator or an inbox would do --------------------------------

  /**
   * The business as the platform sees it. Reading it back through this
   * connection also proves the API and this database are the same stack.
   */
  async tenant(id: string): Promise<{ slug: string; status: string } | null> {
    return this.db.tenant.findUnique({ where: { id }, select: { slug: true, status: true } });
  }

  /** Approves a business that is waiting for approval, as an administrator would from /admin. */
  async approve(tenantId: string): Promise<void> {
    await this.db.tenant.updateMany({
      where: { id: tenantId, status: 'PENDING' },
      data: { status: 'ACTIVE', approvedAt: new Date() },
    });
  }

  /** Puts the business on a plan, as an administrator would from /admin. */
  async usePlan(tenantId: string, planKey: 'PROFESSIONAL' | 'ENTERPRISE'): Promise<void> {
    const plan = await this.db.subscriptionPlan.findFirstOrThrow({ where: { key: planKey } });
    await this.db.subscription.update({ where: { tenantId }, data: { planId: plan.id } });
  }

  /** Stands in for opening the verification email. Only for an address the seed just created. */
  async markEmailVerified(email: string): Promise<void> {
    await this.db.user.updateMany({
      where: { email, emailVerifiedAt: null },
      data: { emailVerifiedAt: new Date() },
    });
  }

  // --- What only the clock can do ----------------------------------------------------------

  /**
   * The API hands over only a booking whose period has not ended. A rental of
   * last month is therefore handed over in two moves, the way `makeRentalLate`
   * in the e2e support bends time for one rental: the booking's end is put an
   * hour ahead for the hand-over, and `settleHandOver` puts it back.
   */
  async openForHandOver(tenantId: string, bookingId: string): Promise<void> {
    await this.db.booking.updateMany({
      where: { tenantId, id: bookingId },
      data: { endsAt: new Date(Date.now() + HOUR_MS) },
    });
  }

  /** Puts the booking's real end back and dates the hand-over when it would have happened. */
  async settleHandOver(
    tenantId: string,
    rental: { bookingId: string; checkedOutAt: Date; dueAt: Date },
    bookingEndsAt: Date,
  ): Promise<void> {
    await this.db.$transaction([
      this.db.booking.updateMany({
        where: { tenantId, id: rental.bookingId },
        data: { endsAt: bookingEndsAt },
      }),
      this.db.rental.updateMany({
        where: { tenantId, bookingId: rental.bookingId },
        data: {
          checkedOutAt: rental.checkedOutAt,
          dueAt: rental.dueAt,
          createdAt: rental.checkedOutAt,
        },
      }),
      this.db.inspection.updateMany({
        where: { tenantId, type: 'CHECK_OUT', rental: { bookingId: rental.bookingId } },
        data: { performedAt: rental.checkedOutAt },
      }),
    ]);
  }

  /** Makes a hold run out now, so the product itself expires the booking. */
  async endHold(tenantId: string, bookingId: string): Promise<void> {
    await this.db.booking.updateMany({
      where: { tenantId, id: bookingId, status: 'PENDING' },
      data: { holdExpiresAt: new Date(Date.now() - 60_000) },
    });
  }

  // --- When a record says it was made ----------------------------------------------------------

  /** When a booking was asked for, confirmed and closed. */
  async dateBooking(
    tenantId: string,
    bookingId: string,
    dates: { createdAt: Date; confirmedAt?: Date | null; closedAt?: Date | null },
  ): Promise<void> {
    await this.db.booking.updateMany({
      where: { tenantId, id: bookingId },
      data: {
        createdAt: dates.createdAt,
        ...(dates.confirmedAt ? { confirmedAt: dates.confirmedAt } : {}),
        ...(dates.closedAt ? { closedAt: dates.closedAt } : {}),
      },
    });
    await this.db.bookingItem.updateMany({
      where: { tenantId, bookingId },
      data: { createdAt: dates.createdAt },
    });
    if (dates.closedAt) {
      await this.db.bookingAllocation.updateMany({
        where: { tenantId, item: { bookingId }, releasedAt: { not: null } },
        data: { releasedAt: dates.closedAt },
      });
    }
  }

  /** What a return wrote: its charges and damage reports carry the time of the return. */
  async dateReturn(tenantId: string, rentalId: string, returnedAt: Date): Promise<void> {
    await this.db.$transaction([
      this.db.rentalCharge.updateMany({
        where: { tenantId, rentalId },
        data: { createdAt: returnedAt },
      }),
      this.db.damageReport.updateMany({
        where: { tenantId, rentalId },
        data: { createdAt: returnedAt },
      }),
      this.db.inspection.updateMany({
        where: { tenantId, rentalId, type: 'CHECK_IN' },
        data: { performedAt: returnedAt },
      }),
    ]);
  }

  async dateCustomer(tenantId: string, customerId: string, createdAt: Date): Promise<void> {
    await this.db.customer.updateMany({
      where: { tenantId, id: customerId },
      data: { createdAt },
    });
  }

  async dateMaintenanceRequest(
    tenantId: string,
    requestId: string,
    dates: { createdAt: Date; closedAt?: Date },
  ): Promise<void> {
    await this.db.maintenanceRequest.updateMany({
      where: { tenantId, id: requestId },
      data: { createdAt: dates.createdAt, ...(dates.closedAt ? { closedAt: dates.closedAt } : {}) },
    });
  }

  async dateWorkOrder(
    tenantId: string,
    workOrderId: string,
    dates: { createdAt: Date; startedAt?: Date; completedAt?: Date },
  ): Promise<void> {
    await this.db.maintenanceWorkOrder.updateMany({
      where: { tenantId, id: workOrderId },
      data: {
        createdAt: dates.createdAt,
        ...(dates.startedAt ? { startedAt: dates.startedAt } : {}),
        ...(dates.completedAt ? { completedAt: dates.completedAt } : {}),
      },
    });
    if (dates.completedAt) {
      await this.db.maintenanceCost.updateMany({
        where: { tenantId, workOrderId },
        data: { createdAt: dates.completedAt },
      });
    }
  }
}
