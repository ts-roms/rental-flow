import { Injectable } from '@nestjs/common';
import { Decimal, Prisma, ZERO } from '@rentflow/database';
import {
  LEDGER_ACCOUNTS,
  type AnalyticsReport,
  type BookingChannel,
  type BookingStatus,
  type BookingsReport,
  type CustomersReport,
  type DashboardMetrics,
  type FinancialReport,
  type InventoryModel,
  type InventoryReport,
  type MaintenanceReport,
  type OverdueRentalRow,
  type RentalsReport,
  type ReportScope,
  type UtilizationRow,
} from '@rentflow/types';
import type { ReportQuery } from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import type { Principal } from '../../../common/http/request-context.js';
import { FinanceReportsService } from '../../payments/application/finance-reports.service.js';
import { addLocalDays, fromLocal, toLocal } from '../../pricing/domain/zoned-time.js';

type Sql = Prisma.Sql;

const money = (value: Decimal | null | undefined): string => (value ?? ZERO).toFixed(2);
const one = (value: Decimal | number | null | undefined): string =>
  new Decimal(value ?? 0).toFixed(1);
const count = (value: bigint | number | null | undefined): number => Number(value ?? 0);

/** part as a share of whole, 0 to 100, one decimal. Nothing of nothing is zero. */
export function percent(part: Decimal | number, whole: Decimal | number): string {
  const total = new Decimal(whole);
  if (total.lte(0)) return '0.0';
  return Decimal.min(new Decimal(part).div(total).mul(100), 100).toFixed(1);
}

/** Bookings that went ahead: their value and their use of units count. */
const KEPT = Prisma.sql`('CONFIRMED', 'CHECKED_OUT', 'COMPLETED')`;
/** Bookings that were confirmed at some point, whatever happened next. */
const CONFIRMED = Prisma.sql`('CONFIRMED', 'CHECKED_OUT', 'COMPLETED', 'NO_SHOW')`;
const REVENUE_CODES = [
  LEDGER_ACCOUNTS.RENTAL_REVENUE.code,
  LEDGER_ACCOUNTS.LATE_FEES.code,
  LEDGER_ACCOUNTS.DAMAGE_RECOVERIES.code,
  LEDGER_ACCOUNTS.SERVICE_REVENUE.code,
];

/** Everything a report query needs to stay inside what was asked and allowed. */
export interface ReportContext {
  tenantId: string;
  T: Sql;
  timezone: string;
  currency: string;
  /** The period as instants: from is included, to is not. */
  from: Date;
  to: Date;
  /** Null means every branch; an empty list means none. */
  branches: string[] | null;
  query: ReportQuery;
  scope: ReportScope;
}

/**
 * The branches a report covers: the one asked for, within those this person
 * is restricted to.
 */
function branchesFor(principal: Principal, asked: string | undefined): string[] | null {
  if (principal.branchIds === null) return asked ? [asked] : null;
  return asked ? principal.branchIds.filter((id) => id === asked) : [...principal.branchIds];
}

const inBranches = (column: string, branches: string[] | null): Sql =>
  branches === null
    ? Prisma.empty
    : Prisma.sql`AND ${Prisma.raw(column)} = ANY(${branches}::uuid[])`;

/** Limits to a category or a rental type. `p` is the alias of rental_products. */
const productFilter = (query: ReportQuery): Sql => Prisma.sql`
  ${query.categoryId ? Prisma.sql`AND p.category_id = ${query.categoryId}::uuid` : Prisma.empty}
  ${
    query.inventoryModel
      ? Prisma.sql`AND p.inventory_model = ${query.inventoryModel}::"InventoryModel"`
      : Prisma.empty
  }`;

/**
 * Bookings created in the period that have at least one line matching the
 * filters. `value` is the rental charges of the matching lines.
 */
const bookingsCte = (c: ReportContext, from = c.from, to = c.to): Sql => Prisma.sql`
  WITH items AS (
    SELECT bi.booking_id, p.category_id, p.inventory_model::text AS model, bi.rental_charges
      FROM booking_items bi
      JOIN rental_products p ON p.tenant_id = bi.tenant_id AND p.id = bi.product_id
     WHERE bi.tenant_id = ${c.T} ${productFilter(c.query)}
  ), b AS (
    SELECT b.id, b.reference, b.status::text AS status, b.channel::text AS channel,
           b.created_at, b.starts_at, b.ends_at, b.branch_id, b.customer_id,
           b.cancellation_reason, v.value
      FROM bookings b
      JOIN LATERAL (
        SELECT sum(i.rental_charges) AS value FROM items i WHERE i.booking_id = b.id
      ) v ON v.value IS NOT NULL
     WHERE b.tenant_id = ${c.T} AND b.status <> 'DRAFT'
       AND b.created_at >= ${from} AND b.created_at < ${to}
       ${inBranches('b.branch_id', c.branches)}
  )`;

interface UtilizationRaw {
  id: string;
  name: string;
  category: string;
  model: InventoryModel;
  units: number;
  bookings: number;
  hours: Decimal;
  value: Decimal;
}

/**
 * Reports over bookings, rentals, inventory, maintenance and customers. Every
 * figure is counted from the business's own rows at the time of asking, inside
 * the tenant transaction, within the branches the person asking can reach.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly finance: FinanceReportsService,
  ) {}

  /** Runs `work` with the period, timezone and branch limits worked out. */
  private within<T>(
    principal: Principal,
    query: ReportQuery,
    work: (tx: TenantTx, context: ReportContext) => Promise<T>,
  ): Promise<T> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { timezone: true, currency: true },
      });
      const context: ReportContext = {
        tenantId,
        T: Prisma.sql`${tenantId}::uuid`,
        timezone: tenant.timezone,
        currency: tenant.currency,
        from: new Date(fromLocal(query.from, 0, tenant.timezone)),
        to: new Date(fromLocal(addLocalDays(query.to, 1), 0, tenant.timezone)),
        branches: branchesFor(principal, query.branchId),
        query,
        scope: {
          from: query.from,
          to: query.to,
          timezone: tenant.timezone,
          currency: tenant.currency,
          branchId: query.branchId ?? null,
          categoryId: query.categoryId ?? null,
          inventoryModel: query.inventoryModel ?? null,
        },
      };
      return work(tx, context);
    });
  }

  // --- Dashboard --------------------------------------------------------------------

  async dashboard(principal: Principal, now = new Date()): Promise<DashboardMetrics> {
    const can = (permission: Parameters<typeof principal.permissions.has>[0]) =>
      principal.permissions.has(permission);
    const base = await this.tenantDb.run(async (tx, tenantId) => {
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { timezone: true, currency: true },
      });
      const T = Prisma.sql`${tenantId}::uuid`;
      const today = toLocal(now, tenant.timezone).date;
      const monthStartDate = `${today.slice(0, 8)}01`;
      const monthStart = new Date(fromLocal(monthStartDate, 0, tenant.timezone));
      const dayStart = new Date(fromLocal(today, 0, tenant.timezone));
      const dayEnd = new Date(fromLocal(addLocalDays(today, 1), 0, tenant.timezone));
      const branches = branchesFor(principal, undefined);

      const bookings = can('bookings.read')
        ? (
            await tx.$queryRaw<
              { month: bigint; pending: bigint; upcoming: bigint; today: bigint }[]
            >`
              SELECT count(*) FILTER (WHERE created_at >= ${monthStart} AND status <> 'DRAFT') AS month,
                     count(*) FILTER (WHERE status = 'PENDING') AS pending,
                     count(*) FILTER (WHERE status = 'CONFIRMED' AND starts_at > ${now}) AS upcoming,
                     count(*) FILTER (WHERE status = 'CONFIRMED'
                                        AND starts_at >= ${dayStart} AND starts_at < ${dayEnd}) AS today
                FROM bookings
               WHERE tenant_id = ${T} ${inBranches('branch_id', branches)}`
          )[0]
        : undefined;

      const rentals = can('rentals.read')
        ? (
            await tx.$queryRaw<{ active: bigint; overdue: bigint; today: bigint }[]>`
              SELECT count(*) AS active,
                     count(*) FILTER (WHERE due_at < ${now}) AS overdue,
                     count(*) FILTER (WHERE due_at >= ${dayStart} AND due_at < ${dayEnd}) AS today
                FROM rental_transactions
               WHERE tenant_id = ${T} AND status = 'ACTIVE'
                 ${inBranches('branch_id', branches)}`
          )[0]
        : undefined;

      const customers = can('customers.read')
        ? (
            await tx.$queryRaw<{ total: bigint; fresh: bigint }[]>`
              SELECT count(*) AS total,
                     count(*) FILTER (WHERE created_at >= ${monthStart}) AS fresh
                FROM customers WHERE tenant_id = ${T}`
          )[0]
        : undefined;

      const inventory = can('inventory.read')
        ? (
            await tx.$queryRaw<{ units: bigint; out: bigint; used: bigint }[]>`
              WITH unit AS (
                SELECT id, operational_status::text IN ('MAINTENANCE', 'DAMAGED', 'LOST') AS out
                  FROM assets
                 WHERE tenant_id = ${T} AND operational_status <> 'RETIRED'
                   ${inBranches('branch_id', branches)}
                UNION ALL
                SELECT id, status::text = 'MAINTENANCE'
                  FROM bookable_resources
                 WHERE tenant_id = ${T} AND status <> 'INACTIVE'
                   ${inBranches('branch_id', branches)}
              ), used AS (
                SELECT DISTINCT coalesce(ri.asset_id, ri.resource_id) AS id
                  FROM rental_items ri
                  JOIN rental_transactions r ON r.tenant_id = ri.tenant_id AND r.id = ri.rental_id
                 WHERE ri.tenant_id = ${T} AND r.status = 'ACTIVE'
                   AND coalesce(ri.asset_id, ri.resource_id) IS NOT NULL
              )
              SELECT count(*) AS units,
                     count(*) FILTER (WHERE unit.out) AS out,
                     count(*) FILTER (WHERE used.id IS NOT NULL) AS used
                FROM unit LEFT JOIN used ON used.id = unit.id`
          )[0]
        : undefined;

      const maintenance = can('maintenance.read')
        ? (
            await tx.$queryRaw<{ open: bigint; overdue: bigint }[]>`
              SELECT count(*) AS open, count(*) FILTER (WHERE planned_end < ${now}) AS overdue
                FROM maintenance_work_orders
               WHERE tenant_id = ${T} AND status IN ('SCHEDULED', 'IN_PROGRESS')
                 ${inBranches('branch_id', branches)}`
          )[0]
        : undefined;

      const perBranch = can('bookings.read')
        ? await tx.$queryRaw<
            {
              id: string;
              name: string;
              bookings: bigint;
              rentals: bigint;
              revenue: Decimal | null;
            }[]
          >`
            SELECT br.id, br.name,
                   (SELECT count(*) FROM bookings b
                     WHERE b.tenant_id = br.tenant_id AND b.branch_id = br.id
                       AND b.status <> 'DRAFT' AND b.created_at >= ${monthStart}) AS bookings,
                   (SELECT count(*) FROM rental_transactions r
                     WHERE r.tenant_id = br.tenant_id AND r.branch_id = br.id
                       AND r.status = 'ACTIVE') AS rentals,
                   (SELECT sum(l.credit - l.debit)
                      FROM financial_ledger l
                      JOIN ledger_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id
                     WHERE l.tenant_id = br.tenant_id AND l.branch_id = br.id
                       AND a.code = ANY(${REVENUE_CODES}) AND l.posted_at >= ${monthStart}) AS revenue
              FROM branches br
             WHERE br.tenant_id = ${T} ${inBranches('br.id', branches)}
             ORDER BY br.name`
        : null;

      return {
        tenant,
        today,
        monthStartDate,
        bookings,
        rentals,
        customers,
        inventory,
        maintenance,
        perBranch,
      };
    });

    // The money figures are the financial summary's own, so the two always agree.
    const summary = can('finance.read')
      ? await this.finance.summary(principal, { from: base.monthStartDate, to: base.today })
      : null;

    return {
      asOf: now.toISOString(),
      timezone: base.tenant.timezone,
      currency: base.tenant.currency,
      bookings: base.bookings
        ? {
            thisMonth: count(base.bookings.month),
            pending: count(base.bookings.pending),
            upcoming: count(base.bookings.upcoming),
            startingToday: count(base.bookings.today),
          }
        : null,
      rentals: base.rentals
        ? {
            active: count(base.rentals.active),
            overdue: count(base.rentals.overdue),
            dueToday: count(base.rentals.today),
          }
        : null,
      customers: base.customers
        ? { total: count(base.customers.total), newThisMonth: count(base.customers.fresh) }
        : null,
      money: summary
        ? {
            revenueThisMonth: summary.revenue.total,
            collectedToday:
              summary.collections.byDay.find((day) => day.date === base.today)?.amount ?? '0.00',
            pendingPayments: summary.outstanding.total,
            depositsHeld: summary.deposits.heldNow,
          }
        : null,
      inventory: base.inventory
        ? {
            units: count(base.inventory.units),
            inUse: count(base.inventory.used),
            outOfService: count(base.inventory.out),
            utilizationPercent: percent(count(base.inventory.used), count(base.inventory.units)),
          }
        : null,
      maintenance: base.maintenance
        ? { openWorkOrders: count(base.maintenance.open), overdue: count(base.maintenance.overdue) }
        : null,
      branches:
        base.perBranch?.map((row) => ({
          id: row.id,
          name: row.name,
          bookingsThisMonth: count(row.bookings),
          activeRentals: count(row.rentals),
          revenueThisMonth: summary ? money(row.revenue) : null,
        })) ?? null,
    };
  }

  // --- Bookings ---------------------------------------------------------------------

  bookings(principal: Principal, query: ReportQuery): Promise<BookingsReport> {
    return this.within(principal, query, async (tx, c) => {
      const cte = bookingsCte(c);
      const kept = Prisma.sql`sum(value) FILTER (WHERE status IN ${KEPT})`;
      const byStatus = await tx.$queryRaw<
        { status: BookingStatus; count: bigint; value: Decimal | null }[]
      >`${cte} SELECT status, count(*) AS count, ${kept} AS value FROM b GROUP BY status ORDER BY status`;
      const byChannel = await tx.$queryRaw<
        { channel: BookingChannel; count: bigint; value: Decimal | null }[]
      >`${cte} SELECT channel, count(*) AS count, ${kept} AS value FROM b GROUP BY channel ORDER BY channel`;
      const byDay = await tx.$queryRaw<{ date: string; count: bigint; value: Decimal | null }[]>`
        ${cte}
        SELECT to_char((created_at AT TIME ZONE ${c.timezone})::date, 'YYYY-MM-DD') AS date,
               count(*) AS count, ${kept} AS value
          FROM b GROUP BY 1 ORDER BY 1`;
      const byCategory = await tx.$queryRaw<
        { id: string; name: string; count: bigint; value: Decimal | null }[]
      >`
        ${cte}
        SELECT cat.id, cat.name, count(DISTINCT b.id) AS count, sum(i.rental_charges) AS value
          FROM b
          JOIN items i ON i.booking_id = b.id
          JOIN rental_categories cat ON cat.tenant_id = ${c.T} AND cat.id = i.category_id
         WHERE b.status IN ${KEPT}
         GROUP BY cat.id, cat.name ORDER BY value DESC, cat.name`;
      const byModel = await tx.$queryRaw<
        { model: InventoryModel; count: bigint; value: Decimal | null }[]
      >`
        ${cte}
        SELECT i.model, count(DISTINCT b.id) AS count, sum(i.rental_charges) AS value
          FROM b JOIN items i ON i.booking_id = b.id
         WHERE b.status IN ${KEPT}
         GROUP BY i.model ORDER BY i.model`;
      const reasons = await tx.$queryRaw<{ reason: string; count: bigint }[]>`
        ${cte}
        SELECT btrim(cancellation_reason) AS reason, count(*) AS count
          FROM b
         WHERE status IN ('CANCELLED', 'REJECTED') AND btrim(cancellation_reason) <> ''
         GROUP BY 1 ORDER BY count DESC, reason LIMIT 5`;
      const totals = await tx.$queryRaw<
        { created: bigint; confirmed: bigint; kept: bigint; value: Decimal | null; lost: bigint }[]
      >`
        ${cte}
        SELECT count(*) AS created,
               count(*) FILTER (WHERE status IN ${CONFIRMED}) AS confirmed,
               count(*) FILTER (WHERE status IN ${KEPT}) AS kept,
               ${kept} AS value,
               count(*) FILTER (WHERE status IN ('CANCELLED', 'REJECTED')) AS lost
          FROM b`;
      const total = totals[0];
      const value = total?.value ?? ZERO;
      const keptCount = count(total?.kept);
      const row = <R extends { count: bigint; value: Decimal | null }>(r: R) => ({
        count: count(r.count),
        value: money(r.value),
      });
      return {
        scope: c.scope,
        created: count(total?.created),
        confirmed: count(total?.confirmed),
        conversionPercent: percent(count(total?.confirmed), count(total?.created)),
        bookedValue: money(value),
        averageValue: money(keptCount > 0 ? value.div(keptCount) : ZERO),
        byStatus: byStatus.map((r) => ({ status: r.status, ...row(r) })),
        byChannel: byChannel.map((r) => ({ channel: r.channel, ...row(r) })),
        byDay: byDay.map((r) => ({ date: r.date, ...row(r) })),
        byCategory: byCategory.map((r) => ({ id: r.id, name: r.name, ...row(r) })),
        byRentalType: byModel.map((r) => ({ inventoryModel: r.model, ...row(r) })),
        cancellations: {
          count: count(total?.lost),
          reasons: reasons.map((r) => ({ reason: r.reason, count: count(r.count) })),
        },
      };
    });
  }

  // --- Rentals ----------------------------------------------------------------------

  /** Rentals out right now and past due, the longest overdue first. */
  overdueNow(
    tx: TenantTx,
    c: Pick<ReportContext, 'T' | 'branches'>,
    now: Date,
    limit: number,
  ): Promise<OverdueRentalRow[]> {
    return tx.$queryRaw<
      {
        rental_id: string;
        booking_id: string;
        reference: string;
        customer: string;
        branch: string;
        due_at: Date;
      }[]
    >`
      SELECT r.id AS rental_id, b.id AS booking_id, b.reference, br.name AS branch, r.due_at,
             CASE WHEN cu.type = 'COMPANY' AND cu.company_name <> '' THEN cu.company_name
                  ELSE btrim(cu.first_name || ' ' || cu.last_name) END AS customer
        FROM rental_transactions r
        JOIN bookings b ON b.tenant_id = r.tenant_id AND b.id = r.booking_id
        JOIN customers cu ON cu.tenant_id = r.tenant_id AND cu.id = r.customer_id
        JOIN branches br ON br.tenant_id = r.tenant_id AND br.id = r.branch_id
       WHERE r.tenant_id = ${c.T} AND r.status = 'ACTIVE' AND r.due_at < ${now}
         ${inBranches('r.branch_id', c.branches)}
       ORDER BY r.due_at, r.id
       LIMIT ${limit}`.then((rows) =>
      rows.map((row) => ({
        rentalId: row.rental_id,
        bookingId: row.booking_id,
        reference: row.reference,
        customerName: row.customer,
        branchName: row.branch,
        dueAt: row.due_at.toISOString(),
        hoursLate: Math.floor((now.getTime() - row.due_at.getTime()) / 3_600_000),
      })),
    );
  }

  rentals(principal: Principal, query: ReportQuery, now = new Date()): Promise<RentalsReport> {
    return this.within(principal, query, async (tx, c) => {
      // A rental matches when its booking has a line in the category or of the type asked for.
      const matches =
        query.categoryId || query.inventoryModel
          ? Prisma.sql`AND EXISTS (
              SELECT 1 FROM booking_items bi
                JOIN rental_products p ON p.tenant_id = bi.tenant_id AND p.id = bi.product_id
               WHERE bi.tenant_id = r.tenant_id AND bi.booking_id = r.booking_id
                 ${productFilter(query)})`
          : Prisma.empty;
      const scope = Prisma.sql`r.tenant_id = ${c.T} ${inBranches('r.branch_id', c.branches)} ${matches}`;
      const [flow] = await tx.$queryRaw<
        { out: bigint; back: bigint; late: bigint; hours: Decimal | null }[]
      >`
        SELECT count(*) FILTER (WHERE r.checked_out_at >= ${c.from} AND r.checked_out_at < ${c.to}) AS out,
               count(*) FILTER (WHERE r.returned_at >= ${c.from} AND r.returned_at < ${c.to}) AS back,
               count(*) FILTER (WHERE r.returned_at >= ${c.from} AND r.returned_at < ${c.to}
                                  AND r.returned_at > r.due_at) AS late,
               (avg(extract(epoch FROM (r.returned_at - r.checked_out_at)) / 3600.0)
                  FILTER (WHERE r.returned_at >= ${c.from} AND r.returned_at < ${c.to}))::numeric AS hours
          FROM rental_transactions r
         WHERE ${scope}`;
      const [extra] = await tx.$queryRaw<
        { extensions: bigint; damages: bigint; fees: bigint; fee_amount: Decimal | null }[]
      >`
        SELECT (SELECT count(*) FROM rental_extensions e
                  JOIN rental_transactions r ON r.tenant_id = e.tenant_id AND r.id = e.rental_id
                 WHERE ${scope} AND e.created_at >= ${c.from} AND e.created_at < ${c.to}) AS extensions,
               (SELECT count(*) FROM damage_reports d
                  JOIN rental_transactions r ON r.tenant_id = d.tenant_id AND r.id = d.rental_id
                 WHERE ${scope} AND d.created_at >= ${c.from} AND d.created_at < ${c.to}) AS damages,
               (SELECT count(*) FROM rental_charges ch
                  JOIN rental_transactions r ON r.tenant_id = ch.tenant_id AND r.id = ch.rental_id
                 WHERE ${scope} AND ch.type = 'LATE_FEE' AND ch.status <> 'WAIVED'
                   AND ch.created_at >= ${c.from} AND ch.created_at < ${c.to}) AS fees,
               (SELECT sum(ch.amount) FROM rental_charges ch
                  JOIN rental_transactions r ON r.tenant_id = ch.tenant_id AND r.id = ch.rental_id
                 WHERE ${scope} AND ch.type = 'LATE_FEE' AND ch.status <> 'WAIVED'
                   AND ch.created_at >= ${c.from} AND ch.created_at < ${c.to}) AS fee_amount`;
      return {
        scope: c.scope,
        handedOver: count(flow?.out),
        returned: count(flow?.back),
        returnedLate: count(flow?.late),
        averageHours: one(flow?.hours),
        extensions: count(extra?.extensions),
        damageReports: count(extra?.damages),
        lateFees: { count: count(extra?.fees), value: money(extra?.fee_amount) },
        overdueNow: await this.overdueNow(tx, c, now, 50),
      };
    });
  }

  // --- Inventory and utilization ----------------------------------------------------

  /**
   * How much of the period each product's units were booked. Time booked is the
   * time kept for bookings that went ahead, buffers included, cut to the period.
   */
  async utilizationRows(tx: TenantTx, c: ReportContext): Promise<UtilizationRow[]> {
    const rows = await tx.$queryRaw<UtilizationRaw[]>`
      WITH prod AS (
        SELECT p.id, p.name, p.inventory_model::text AS model, cat.name AS category
          FROM rental_products p
          JOIN rental_categories cat ON cat.tenant_id = p.tenant_id AND cat.id = p.category_id
         WHERE p.tenant_id = ${c.T} AND p.status <> 'ARCHIVED' ${productFilter(c.query)}
      ), units AS (
        SELECT product_id, count(*) AS units FROM assets
         WHERE tenant_id = ${c.T} AND operational_status <> 'RETIRED'
           ${inBranches('branch_id', c.branches)}
         GROUP BY 1
        UNION ALL
        SELECT product_id, count(*) FROM bookable_resources
         WHERE tenant_id = ${c.T} AND status <> 'INACTIVE'
           ${inBranches('branch_id', c.branches)}
         GROUP BY 1
        UNION ALL
        SELECT product_id, sum(greatest(quantity_total - quantity_unavailable, 0))
          FROM inventory_balances
         WHERE tenant_id = ${c.T} ${inBranches('branch_id', c.branches)}
         GROUP BY 1
      ), unit_total AS (
        SELECT product_id, sum(units) AS units FROM units GROUP BY 1
      ), used AS (
        SELECT bi.product_id, count(DISTINCT b.id) AS bookings,
               sum(a.quantity * extract(epoch FROM (least(a.ends_at, ${c.to}::timestamptz)
                                                  - greatest(a.starts_at, ${c.from}::timestamptz)))) / 3600.0 AS hours
          FROM booking_allocations a
          JOIN booking_items bi ON bi.tenant_id = a.tenant_id AND bi.id = a.booking_item_id
          JOIN bookings b ON b.tenant_id = bi.tenant_id AND b.id = bi.booking_id
         WHERE a.tenant_id = ${c.T} AND a.kind <> 'BLOCK' AND b.status IN ${KEPT}
           AND a.starts_at < ${c.to} AND a.ends_at > ${c.from}
           ${inBranches('b.branch_id', c.branches)}
         GROUP BY 1
      ), worth AS (
        SELECT bi.product_id, sum(bi.rental_charges) AS value
          FROM booking_items bi
          JOIN bookings b ON b.tenant_id = bi.tenant_id AND b.id = bi.booking_id
         WHERE bi.tenant_id = ${c.T} AND b.status IN ${KEPT}
           AND bi.starts_at < ${c.to} AND bi.ends_at > ${c.from}
           ${inBranches('b.branch_id', c.branches)}
         GROUP BY 1
      )
      SELECT prod.id, prod.name, prod.category, prod.model,
             coalesce(unit_total.units, 0)::int AS units,
             coalesce(used.bookings, 0)::int AS bookings,
             coalesce(used.hours, 0)::numeric(16, 2) AS hours,
             coalesce(worth.value, 0) AS value
        FROM prod
        LEFT JOIN unit_total ON unit_total.product_id = prod.id
        LEFT JOIN used ON used.product_id = prod.id
        LEFT JOIN worth ON worth.product_id = prod.id
       ORDER BY prod.name, prod.id`;
    const periodHours = new Decimal(c.to.getTime() - c.from.getTime()).div(3_600_000);
    return rows.map((row) => {
      const available = periodHours.mul(row.units);
      return {
        productId: row.id,
        productName: row.name,
        categoryName: row.category,
        inventoryModel: row.model,
        units: row.units,
        bookings: row.bookings,
        bookedHours: one(row.hours),
        availableHours: one(available),
        utilizationPercent: percent(row.hours, available),
        bookedValue: money(row.value),
      };
    });
  }

  inventory(principal: Principal, query: ReportQuery): Promise<InventoryReport> {
    return this.within(principal, query, async (tx, c) => {
      const filter = productFilter(query);
      const assets = await tx.$queryRaw<{ status: string; count: bigint }[]>`
        SELECT a.operational_status::text AS status, count(*) AS count
          FROM assets a
          JOIN rental_products p ON p.tenant_id = a.tenant_id AND p.id = a.product_id
         WHERE a.tenant_id = ${c.T} ${inBranches('a.branch_id', c.branches)} ${filter}
         GROUP BY 1 ORDER BY 1`;
      const resources = await tx.$queryRaw<{ status: string; count: bigint }[]>`
        SELECT r.status::text AS status, count(*) AS count
          FROM bookable_resources r
          JOIN rental_products p ON p.tenant_id = r.tenant_id AND p.id = r.product_id
         WHERE r.tenant_id = ${c.T} ${inBranches('r.branch_id', c.branches)} ${filter}
         GROUP BY 1 ORDER BY 1`;
      const [stock] = await tx.$queryRaw<{ total: bigint | null; out: bigint | null }[]>`
        SELECT sum(s.quantity_total) AS total, sum(s.quantity_unavailable) AS out
          FROM inventory_balances s
          JOIN rental_products p ON p.tenant_id = s.tenant_id AND p.id = s.product_id
         WHERE s.tenant_id = ${c.T} ${inBranches('s.branch_id', c.branches)} ${filter}`;
      return {
        scope: c.scope,
        assets: assets.map((row) => ({ status: row.status, count: count(row.count) })),
        resources: resources.map((row) => ({ status: row.status, count: count(row.count) })),
        stock: { total: count(stock?.total), unavailable: count(stock?.out) },
        utilization: await this.utilizationRows(tx, c),
      };
    });
  }

  // --- Maintenance ------------------------------------------------------------------

  /** Work per unit in the period: orders completed, their cost, and time out of service. */
  maintenanceUnits(tx: TenantTx, c: ReportContext, limit: number) {
    return tx.$queryRaw<
      {
        kind: 'ASSET' | 'RESOURCE';
        id: string;
        label: string;
        product: string;
        orders: bigint;
        cost: Decimal | null;
        hours: Decimal | null;
      }[]
    >`
      ${this.workOrdersCte(c)}
      SELECT wo.kind, wo.unit_id AS id, wo.label, wo.product, count(*) AS orders,
             (SELECT sum(mc.amount) FROM maintenance_costs mc
               WHERE mc.tenant_id = ${c.T} AND mc.work_order_id = ANY(array_agg(wo.id))) AS cost,
             (sum(extract(epoch FROM (wo.completed_at - wo.started_at)) / 3600.0)
                FILTER (WHERE wo.out_of_service AND wo.status = 'COMPLETED'))::numeric AS hours
        FROM wo
       WHERE wo.created_at >= ${c.from} AND wo.created_at < ${c.to}
       GROUP BY wo.kind, wo.unit_id, wo.label, wo.product
       ORDER BY orders DESC, wo.label
       LIMIT ${limit}`;
  }

  /** Work orders the caller can reach, with the unit each is for. */
  private workOrdersCte(c: ReportContext): Sql {
    return Prisma.sql`
      WITH unit AS (
        SELECT 'ASSET' AS kind, a.id, a.asset_tag AS label, p.name AS product
          FROM assets a
          JOIN rental_products p ON p.tenant_id = a.tenant_id AND p.id = a.product_id
         WHERE a.tenant_id = ${c.T} ${productFilter(c.query)}
        UNION ALL
        SELECT 'RESOURCE', r.id, r.name, p.name
          FROM bookable_resources r
          JOIN rental_products p ON p.tenant_id = r.tenant_id AND p.id = r.product_id
         WHERE r.tenant_id = ${c.T} ${productFilter(c.query)}
      ), wo AS (
        SELECT w.id, w.type::text AS type, w.status::text AS status, w.out_of_service,
               w.planned_end, w.started_at, w.completed_at, w.created_at, w.updated_at,
               unit.kind, unit.id AS unit_id, unit.label, unit.product
          FROM maintenance_work_orders w
          JOIN unit ON unit.id = coalesce(w.asset_id, w.resource_id)
         WHERE w.tenant_id = ${c.T} ${inBranches('w.branch_id', c.branches)}
      )`;
  }

  maintenance(
    principal: Principal,
    query: ReportQuery,
    now = new Date(),
  ): Promise<MaintenanceReport> {
    return this.within(principal, query, async (tx, c) => {
      const cte = this.workOrdersCte(c);
      const [orders] = await tx.$queryRaw<
        {
          created: bigint;
          completed: bigint;
          cancelled: bigint;
          open: bigint;
          overdue: bigint;
          hours: Decimal | null;
        }[]
      >`
        ${cte}
        SELECT count(*) FILTER (WHERE created_at >= ${c.from} AND created_at < ${c.to}) AS created,
               count(*) FILTER (WHERE status = 'COMPLETED'
                                  AND completed_at >= ${c.from} AND completed_at < ${c.to}) AS completed,
               count(*) FILTER (WHERE status = 'CANCELLED'
                                  AND updated_at >= ${c.from} AND updated_at < ${c.to}) AS cancelled,
               count(*) FILTER (WHERE status IN ('SCHEDULED', 'IN_PROGRESS')) AS open,
               count(*) FILTER (WHERE status IN ('SCHEDULED', 'IN_PROGRESS')
                                  AND planned_end < ${now}) AS overdue,
               (sum(extract(epoch FROM (completed_at - started_at)) / 3600.0)
                  FILTER (WHERE out_of_service AND status = 'COMPLETED'
                            AND completed_at >= ${c.from} AND completed_at < ${c.to}))::numeric AS hours
          FROM wo`;
      const byType = await tx.$queryRaw<{ type: string; count: bigint }[]>`
        ${cte}
        SELECT type, count(*) AS count FROM wo
         WHERE created_at >= ${c.from} AND created_at < ${c.to}
         GROUP BY type ORDER BY type`;
      const [cost] = await tx.$queryRaw<{ amount: Decimal | null }[]>`
        ${cte}
        SELECT sum(mc.amount) AS amount
          FROM maintenance_costs mc JOIN wo ON wo.id = mc.work_order_id
         WHERE mc.tenant_id = ${c.T} AND mc.created_at >= ${c.from} AND mc.created_at < ${c.to}`;
      // Requests carry no product filter of their own: they follow the unit.
      const [requests] = await tx.$queryRaw<{ opened: bigint; resolved: bigint }[]>`
        SELECT count(*) FILTER (WHERE q.created_at >= ${c.from} AND q.created_at < ${c.to}) AS opened,
               count(*) FILTER (WHERE q.status = 'RESOLVED'
                                  AND q.closed_at >= ${c.from} AND q.closed_at < ${c.to}) AS resolved
          FROM maintenance_requests q
         WHERE q.tenant_id = ${c.T} ${inBranches('q.branch_id', c.branches)}
           ${
             query.categoryId || query.inventoryModel
               ? Prisma.sql`AND EXISTS (
                   SELECT 1 FROM rental_products p
                    WHERE p.tenant_id = q.tenant_id
                      AND p.id = coalesce(
                            (SELECT a.product_id FROM assets a WHERE a.id = q.asset_id),
                            (SELECT r.product_id FROM bookable_resources r WHERE r.id = q.resource_id))
                      ${productFilter(query)})`
               : Prisma.empty
           }`;
      const units = await this.maintenanceUnits(tx, c, 10);
      return {
        scope: c.scope,
        requests: { opened: count(requests?.opened), resolved: count(requests?.resolved) },
        workOrders: {
          created: count(orders?.created),
          completed: count(orders?.completed),
          cancelled: count(orders?.cancelled),
          open: count(orders?.open),
          overdue: count(orders?.overdue),
        },
        byType: byType.map((row) => ({ type: row.type, count: count(row.count) })),
        cost: money(cost?.amount),
        downtimeHours: one(orders?.hours),
        topUnits: units.map((row) => ({
          kind: row.kind,
          id: row.id,
          label: row.label,
          productName: row.product,
          workOrders: count(row.orders),
          cost: money(row.cost),
          downtimeHours: one(row.hours),
        })),
      };
    });
  }

  // --- Customers --------------------------------------------------------------------

  /** Customers by the value of their bookings created in the period. */
  topCustomers(tx: TenantTx, c: ReportContext, limit: number) {
    return tx.$queryRaw<{ id: string; name: string; count: bigint; value: Decimal | null }[]>`
      ${bookingsCte(c)}
      SELECT cu.id,
             CASE WHEN cu.type = 'COMPANY' AND cu.company_name <> '' THEN cu.company_name
                  ELSE btrim(cu.first_name || ' ' || cu.last_name) END AS name,
             count(*) AS count, sum(b.value) AS value
        FROM b JOIN customers cu ON cu.tenant_id = ${c.T} AND cu.id = b.customer_id
       WHERE b.status IN ${KEPT}
       GROUP BY cu.id, name
       ORDER BY value DESC, name, cu.id
       LIMIT ${limit}`;
  }

  /** Customers who booked in the period, and how many of them had booked before it. */
  private async retention(tx: TenantTx, c: ReportContext) {
    const [row] = await tx.$queryRaw<{ active: bigint; returning: bigint }[]>`
      ${bookingsCte(c)}
      , who AS (SELECT DISTINCT customer_id FROM b WHERE status IN ${CONFIRMED})
      SELECT count(*) AS active,
             count(*) FILTER (WHERE EXISTS (
               SELECT 1 FROM bookings earlier
                WHERE earlier.tenant_id = ${c.T} AND earlier.customer_id = who.customer_id
                  AND earlier.status IN ${CONFIRMED} AND earlier.created_at < ${c.from})) AS returning
        FROM who`;
    return { active: count(row?.active), returning: count(row?.returning) };
  }

  customers(principal: Principal, query: ReportQuery): Promise<CustomersReport> {
    return this.within(principal, query, async (tx, c) => {
      const [totals] = await tx.$queryRaw<{ total: bigint; fresh: bigint }[]>`
        SELECT count(*) AS total,
               count(*) FILTER (WHERE created_at >= ${c.from} AND created_at < ${c.to}) AS fresh
          FROM customers WHERE tenant_id = ${c.T}`;
      const kept = await this.retention(tx, c);
      const top = await this.topCustomers(tx, c, 10);
      return {
        scope: c.scope,
        total: count(totals?.total),
        newCustomers: count(totals?.fresh),
        active: kept.active,
        returning: kept.returning,
        retentionPercent: percent(kept.returning, kept.active),
        top: top.map((row) => ({
          id: row.id,
          name: row.name,
          count: count(row.count),
          value: money(row.value),
        })),
      };
    });
  }

  // --- Money ------------------------------------------------------------------------

  async financial(principal: Principal, query: ReportQuery): Promise<FinancialReport> {
    const summary = await this.finance.summary(principal, {
      from: query.from,
      to: query.to,
      ...(query.branchId ? { branchId: query.branchId } : {}),
    });
    return this.within(principal, query, async (tx, c) => {
      const [discounts] = await tx.$queryRaw<{ bookings: bigint; amount: Decimal | null }[]>`
        SELECT count(DISTINCT b.id) AS bookings,
               sum(abs((bi.pricing_snapshot #>> '{quote,breakdown,discountTotal}')::numeric)) AS amount
          FROM booking_items bi
          JOIN bookings b ON b.tenant_id = bi.tenant_id AND b.id = bi.booking_id
          JOIN rental_products p ON p.tenant_id = bi.tenant_id AND p.id = bi.product_id
         WHERE bi.tenant_id = ${c.T} AND b.status IN ${KEPT}
           AND b.created_at >= ${c.from} AND b.created_at < ${c.to}
           AND coalesce((bi.pricing_snapshot #>> '{quote,breakdown,discountTotal}')::numeric, 0) <> 0
           ${inBranches('b.branch_id', c.branches)} ${productFilter(query)}`;
      const byBranch = await tx.$queryRaw<
        { id: string; name: string; revenue: Decimal | null; collections: Decimal | null }[]
      >`
        SELECT br.id, br.name,
               (SELECT sum(l.credit - l.debit)
                  FROM financial_ledger l
                  JOIN ledger_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id
                 WHERE l.tenant_id = br.tenant_id AND l.branch_id = br.id
                   AND a.code = ANY(${REVENUE_CODES})
                   AND l.posted_at >= ${c.from} AND l.posted_at < ${c.to}) AS revenue,
               (SELECT sum(pay.amount) FROM payments pay
                 WHERE pay.tenant_id = br.tenant_id AND pay.branch_id = br.id
                   AND pay.status = 'SUCCEEDED'
                   AND pay.received_at >= ${c.from} AND pay.received_at < ${c.to}) AS collections
          FROM branches br
         WHERE br.tenant_id = ${c.T} ${inBranches('br.id', c.branches)}
         ORDER BY br.name`;
      const penalties = new Decimal(summary.revenue.lateFees).plus(summary.revenue.damages);
      return {
        scope: c.scope,
        summary,
        discounts: { count: count(discounts?.bookings), value: money(discounts?.amount) },
        penalties: {
          lateFees: summary.revenue.lateFees,
          damages: summary.revenue.damages,
          total: money(penalties),
        },
        byBranch: byBranch.map((row) => ({
          id: row.id,
          name: row.name,
          revenue: money(row.revenue),
          collections: money(row.collections),
        })),
      };
    });
  }

  // --- Analytics --------------------------------------------------------------------

  analytics(principal: Principal, query: ReportQuery): Promise<AnalyticsReport> {
    return this.within(principal, query, async (tx, c) => {
      const totalsOf = async (from: Date, to: Date) => {
        const [row] = await tx.$queryRaw<
          { created: bigint; confirmed: bigint; kept: bigint; value: Decimal | null }[]
        >`
          ${bookingsCte(c, from, to)}
          SELECT count(*) AS created,
                 count(*) FILTER (WHERE status IN ${CONFIRMED}) AS confirmed,
                 count(*) FILTER (WHERE status IN ${KEPT}) AS kept,
                 sum(value) FILTER (WHERE status IN ${KEPT}) AS value
            FROM b`;
        return {
          created: count(row?.created),
          confirmed: count(row?.confirmed),
          kept: count(row?.kept),
          value: row?.value ?? ZERO,
        };
      };
      const days = Math.round((Date.parse(query.to) - Date.parse(query.from)) / 86_400_000) + 1;
      const previousTo = addLocalDays(query.from, -1);
      const previousFrom = addLocalDays(query.from, -days);
      const now = await totalsOf(c.from, c.to);
      const before = await totalsOf(new Date(fromLocal(previousFrom, 0, c.timezone)), c.from);
      const kept = await this.retention(tx, c);
      const rows = await this.utilizationRows(tx, c);
      const by = (key: (row: UtilizationRow) => number, direction: 1 | -1) =>
        [...rows].sort(
          (a, b) => direction * (key(a) - key(b)) || a.productName.localeCompare(b.productName),
        );

      // When rentals start, for bookings that went ahead and start in the period.
      const starts = Prisma.sql`
        FROM bookings b
       WHERE b.tenant_id = ${c.T} AND b.status IN ${KEPT}
         AND b.starts_at >= ${c.from} AND b.starts_at < ${c.to}
         ${inBranches('b.branch_id', c.branches)}
         ${
           query.categoryId || query.inventoryModel
             ? Prisma.sql`AND EXISTS (
                 SELECT 1 FROM booking_items bi
                   JOIN rental_products p ON p.tenant_id = bi.tenant_id AND p.id = bi.product_id
                  WHERE bi.tenant_id = b.tenant_id AND bi.booking_id = b.id
                    ${productFilter(query)})`
             : Prisma.empty
         }`;
      const weekdays = await tx.$queryRaw<{ weekday: number; bookings: bigint }[]>`
        SELECT (extract(isodow FROM b.starts_at AT TIME ZONE ${c.timezone})::int - 1) AS weekday,
               count(*) AS bookings ${starts} GROUP BY 1 ORDER BY 1`;
      const hours = await tx.$queryRaw<{ hour: number; bookings: bigint }[]>`
        SELECT extract(hour FROM b.starts_at AT TIME ZONE ${c.timezone})::int AS hour,
               count(*) AS bookings ${starts} GROUP BY 1 ORDER BY 1`;
      const weeks = await tx.$queryRaw<{ week: string; count: bigint; value: Decimal | null }[]>`
        SELECT to_char(date_trunc('week', b.starts_at AT TIME ZONE ${c.timezone}), 'YYYY-MM-DD') AS week,
               count(*) AS count, sum(b.rental_charges) AS value ${starts} GROUP BY 1 ORDER BY 1`;

      return {
        scope: c.scope,
        previous: {
          from: previousFrom,
          to: previousTo,
          bookings: before.created,
          bookedValue: money(before.value),
        },
        bookings: now.created,
        bookedValue: money(now.value),
        averageBookingValue: money(now.kept > 0 ? now.value.div(now.kept) : ZERO),
        conversionPercent: percent(now.confirmed, now.created),
        retentionPercent: percent(kept.returning, kept.active),
        bestProducts: by((row) => Number(row.bookedValue), -1)
          .filter((row) => Number(row.bookedValue) > 0)
          .slice(0, 10),
        mostRented: by((row) => row.bookings, -1)
          .filter((row) => row.bookings > 0)
          .slice(0, 10),
        underutilized: by((row) => Number(row.utilizationPercent), 1)
          .filter((row) => row.units > 0)
          .slice(0, 10),
        peakWeekdays: weekdays.map((row) => ({
          weekday: row.weekday,
          bookings: count(row.bookings),
        })),
        peakHours: hours.map((row) => ({ hour: row.hour, bookings: count(row.bookings) })),
        demandByWeek: weeks.map((row) => ({
          weekStart: row.week,
          count: count(row.count),
          value: money(row.value),
        })),
      };
    });
  }

  // --- For exports and the assistant ------------------------------------------------

  /** Runs `work` with the same period and branch limits the reports use. */
  scoped<T>(
    principal: Principal,
    query: ReportQuery,
    work: (tx: TenantTx, context: ReportContext) => Promise<T>,
  ): Promise<T> {
    return this.within(principal, query, work);
  }

  /** One line per booking created in the period. */
  bookingRows(tx: TenantTx, c: ReportContext, limit: number) {
    return tx.$queryRaw<
      {
        reference: string;
        created_at: Date;
        customer: string;
        branch: string;
        channel: string;
        status: string;
        starts_at: Date;
        ends_at: Date;
        value: Decimal;
      }[]
    >`
      ${bookingsCte(c)}
      SELECT b.reference, b.created_at, br.name AS branch, b.channel, b.status,
             b.starts_at, b.ends_at, b.value,
             CASE WHEN cu.type = 'COMPANY' AND cu.company_name <> '' THEN cu.company_name
                  ELSE btrim(cu.first_name || ' ' || cu.last_name) END AS customer
        FROM b
        JOIN customers cu ON cu.tenant_id = ${c.T} AND cu.id = b.customer_id
        JOIN branches br ON br.tenant_id = ${c.T} AND br.id = b.branch_id
       ORDER BY b.created_at, b.id
       LIMIT ${limit}`;
  }
}
