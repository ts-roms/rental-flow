import { Injectable } from '@nestjs/common';
import { expireBookingHolds } from '@rentflow/database';
import {
  ASSET_OPERATIONAL_STATUSES,
  AuthErrorCodes,
  BOOKING_STATUSES,
  type BookingStatusCounts,
  type DashboardStats,
  type ReportDateRange,
} from '@rentflow/types';
import type { DashboardStatsQuery } from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';
import { tenantTimezone } from '../../bookings/application/bookings.support.js';
import { branchScope } from '../../catalog/application/catalog.support.js';
import { MaintenanceService } from '../../maintenance/application/maintenance.service.js';
import { FinanceReportsService } from '../../payments/application/finance-reports.service.js';
import { addLocalDays, fromLocal } from '../../pricing/domain/zoned-time.js';
import { CustomerRequestsService } from '../../storefront/application/customer-requests.service.js';

const DAY_MS = 86_400_000;

/** Which sections the caller may see: each needs the permission its own page needs. */
interface Readable {
  bookings: boolean;
  rentals: boolean;
  inventory: boolean;
  maintenance: boolean;
  finance: boolean;
}

function readableBy(principal: Principal): Readable {
  const can = principal.permissions;
  return {
    bookings: can.has('bookings.read'),
    rentals: can.has('rentals.read'),
    inventory: can.has('inventory.read'),
    maintenance: can.has('maintenance.read'),
    finance: can.has('finance.read'),
  };
}

/** The same number of days, ending the day before the period starts. */
export function previousOf(period: ReportDateRange): ReportDateRange {
  const days = Math.round((Date.parse(period.to) - Date.parse(period.from)) / DAY_MS) + 1;
  return { from: addLocalDays(period.from, -days), to: addLocalDays(period.from, -1) };
}

function zeroed<K extends string>(keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((key) => [key, 0])) as Record<K, number>;
}

/**
 * The tenant dashboard's figures in one answer.
 *
 * Counts are taken with the same filters, branch restriction included, as the
 * booking, rental, and asset lists, so the dashboard shows the totals those
 * pages show. Maintenance, customer requests, and money come from the services
 * behind their own pages, so they cannot drift from them.
 */
@Injectable()
export class DashboardStatsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly finance: FinanceReportsService,
    private readonly maintenance: MaintenanceService,
    private readonly requests: CustomerRequestsService,
  ) {}

  async stats(
    principal: Principal,
    query: DashboardStatsQuery,
    now = new Date(),
  ): Promise<DashboardStats> {
    if (!principal.tenantId) {
      throw new AppException(
        403,
        AuthErrorCodes.NO_TENANT_CONTEXT,
        'No business is selected for this session.',
      );
    }
    const readable = readableBy(principal);
    if (!Object.values(readable).some(Boolean)) {
      throw new AppException(
        403,
        AuthErrorCodes.PERMISSION_DENIED,
        'You do not have permission to do this.',
      );
    }

    const period: ReportDateRange = { from: query.from, to: query.to };
    const previousPeriod: ReportDateRange =
      query.prevFrom && query.prevTo
        ? { from: query.prevFrom, to: query.prevTo }
        : previousOf(period);

    const [counts, maintenance, requests, financeNow, financeBefore] = await Promise.all([
      this.counts(principal, readable, period, previousPeriod, now),
      readable.maintenance ? this.maintenance.overview(principal, now) : undefined,
      readable.bookings ? this.requests.openCount(principal) : undefined,
      readable.finance ? this.finance.summary(principal, period) : undefined,
      readable.finance ? this.finance.summary(principal, previousPeriod) : undefined,
    ]);

    return {
      period,
      previousPeriod,
      timezone: counts.timezone,
      ...(counts.bookings && { bookings: counts.bookings }),
      ...(requests && { customerRequests: requests }),
      ...(counts.rentals && { rentals: counts.rentals }),
      ...(counts.assets && { assets: counts.assets }),
      ...(maintenance && { maintenance }),
      ...(financeNow &&
        financeBefore && { finance: { current: financeNow, previous: financeBefore } }),
    };
  }

  /** Bookings, rentals, and assets, counted in one transaction. */
  private counts(
    principal: Principal,
    readable: Readable,
    period: ReportDateRange,
    previousPeriod: ReportDateRange,
    now: Date,
  ) {
    return this.tenantDb.run(async (tx, tenantId) => {
      const timezone = await tenantTimezone(tx, tenantId);
      const scope = { tenantId, ...branchScope(principal) };

      let bookings: DashboardStats['bookings'];
      if (readable.bookings) {
        // Holds that ran out are no longer pending, exactly as the booking list sees them.
        await expireBookingHolds(tx, now, tenantId);
        const [current, previous, pending] = await Promise.all([
          bookingsIn(tx, scope, period, timezone),
          bookingsIn(tx, scope, previousPeriod, timezone),
          tx.booking.count({ where: { ...scope, status: 'PENDING' } }),
        ]);
        bookings = { current, previous, pending };
      }

      let rentals: DashboardStats['rentals'];
      if (readable.rentals) {
        const [active, overdue] = await Promise.all([
          tx.rental.count({ where: { ...scope, status: 'ACTIVE' } }),
          tx.rental.count({ where: { ...scope, status: 'ACTIVE', dueAt: { lt: now } } }),
        ]);
        rentals = { active, overdue };
      }

      let assets: DashboardStats['assets'];
      if (readable.inventory) {
        const groups = await tx.asset.groupBy({
          by: ['operationalStatus'],
          where: scope,
          _count: { _all: true },
        });
        const byStatus = zeroed(ASSET_OPERATIONAL_STATUSES);
        for (const group of groups) byStatus[group.operationalStatus] = group._count._all;
        assets = { byStatus };
      }

      return { timezone, bookings, rentals, assets };
    });
  }
}

/**
 * Bookings whose period overlaps the dates, by status. The dates run from the
 * first midnight to the one after the last day, in the business's time zone.
 */
async function bookingsIn(
  tx: TenantTx,
  scope: { tenantId: string; branchId?: { in: string[] } },
  range: ReportDateRange,
  timezone: string,
): Promise<BookingStatusCounts> {
  const from = new Date(fromLocal(range.from, 0, timezone));
  const to = new Date(fromLocal(addLocalDays(range.to, 1), 0, timezone));
  const groups = await tx.booking.groupBy({
    by: ['status'],
    where: { ...scope, startsAt: { lt: to }, endsAt: { gt: from } },
    _count: { _all: true },
  });
  const byStatus = zeroed(BOOKING_STATUSES);
  let total = 0;
  for (const group of groups) {
    byStatus[group.status] = group._count._all;
    total += group._count._all;
  }
  return { total, byStatus };
}
