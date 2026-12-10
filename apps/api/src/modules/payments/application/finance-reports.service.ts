import { Injectable } from '@nestjs/common';
import { Decimal, Prisma, ZERO } from '@rentflow/database';
import {
  LEDGER_ACCOUNTS,
  type BookingStatus,
  type FinanceSummary,
  type LedgerAccountType,
  type LedgerEntryInfo,
  type LedgerSourceType,
  type OutstandingRow,
  type PaginationMeta,
  type PaymentMethod,
  type TrialBalance,
} from '@rentflow/types';
import {
  totalPages,
  type FinanceSummaryQuery,
  type LedgerQuery,
  type OutstandingQuery,
} from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import type { Principal } from '../../../common/http/request-context.js';
import { customerName } from '../../customers/application/customers.service.js';
import { addLocalDays, fromLocal } from '../../pricing/domain/zoned-time.js';
import { naturalBalance } from './ledger.service.js';

const money = (value: Decimal | null | undefined): string => (value ?? ZERO).toFixed(2);

/**
 * The branches a report covers: the one asked for, within those this person
 * is restricted to. Null means every branch; an empty list means none.
 */
function branchesFor(principal: Principal, asked: string | undefined): string[] | null {
  if (principal.branchIds === null) return asked ? [asked] : null;
  return asked ? principal.branchIds.filter((id) => id === asked) : [...principal.branchIds];
}

const inBranches = (column: string, branches: string[] | null): Prisma.Sql =>
  branches === null
    ? Prisma.empty
    : Prisma.sql`AND ${Prisma.raw(column)} = ANY(${branches}::uuid[])`;

/**
 * What every booking still owes, worked out in the database from the same
 * records and by the same rules as a single booking's balance.
 */
const outstandingRows = (tenantId: string, branches: string[] | null): Prisma.Sql => Prisma.sql`
  WITH paid AS (
    SELECT p.booking_id, a.target_type, a.charge_id, sum(a.amount) AS amount
      FROM payment_allocations a
      JOIN payments p ON p.tenant_id = a.tenant_id AND p.id = a.payment_id
     WHERE a.tenant_id = ${tenantId}::uuid AND p.status = 'SUCCEEDED'
     GROUP BY 1, 2, 3
  ), deducted AS (
    SELECT booking_id, charge_id, sum(amount) AS amount
      FROM deposit_movements
     WHERE tenant_id = ${tenantId}::uuid AND type = 'DEDUCTED'
     GROUP BY 1, 2
  ), refunded AS (
    SELECT booking_id, target_type, charge_id, sum(amount) AS amount
      FROM refunds
     WHERE tenant_id = ${tenantId}::uuid AND status = 'SUCCEEDED'
     GROUP BY 1, 2, 3
  ), deposit AS (
    SELECT booking_id,
           coalesce(sum(amount) FILTER (WHERE type = 'COLLECTED'), 0) AS collected,
           coalesce(sum(amount) FILTER (WHERE type = 'REFUNDED'), 0) AS refunded
      FROM deposit_movements
     WHERE tenant_id = ${tenantId}::uuid
     GROUP BY 1
  ), extra AS (
    SELECT r.booking_id,
           sum(greatest(c.amount - coalesce(p.amount, 0) - coalesce(d.amount, 0)
                        + coalesce(f.amount, 0), 0)) AS amount
      FROM rental_charges c
      JOIN rental_transactions r ON r.tenant_id = c.tenant_id AND r.id = c.rental_id
      LEFT JOIN paid p
        ON p.booking_id = r.booking_id AND p.target_type = 'CHARGE' AND p.charge_id = c.id
      LEFT JOIN deducted d ON d.booking_id = r.booking_id AND d.charge_id = c.id
      LEFT JOIN refunded f
        ON f.booking_id = r.booking_id AND f.target_type = 'CHARGE' AND f.charge_id = c.id
     WHERE c.tenant_id = ${tenantId}::uuid AND c.status = 'PENDING'
     GROUP BY 1
  ), owed AS (
    SELECT b.id, b.reference, b.status::text AS status, b.ends_at, b.currency,
           b.branch_id, b.customer_id,
           greatest(b.rental_charges - coalesce(p.amount, 0) - coalesce(d.amount, 0)
                    + coalesce(f.amount, 0), 0) AS charges,
           CASE WHEN b.status IN ('CONFIRMED', 'CHECKED_OUT')
                THEN greatest(b.deposit_amount - coalesce(dep.collected, 0)
                              + coalesce(dep.refunded, 0), 0)
                ELSE 0 END AS deposit,
           coalesce(e.amount, 0) AS extra
      FROM bookings b
      LEFT JOIN paid p ON p.booking_id = b.id AND p.target_type = 'BOOKING'
      LEFT JOIN deducted d ON d.booking_id = b.id AND d.charge_id IS NULL
      LEFT JOIN refunded f ON f.booking_id = b.id AND f.target_type = 'BOOKING'
      LEFT JOIN deposit dep ON dep.booking_id = b.id
      LEFT JOIN extra e ON e.booking_id = b.id
     WHERE b.tenant_id = ${tenantId}::uuid
       AND b.status IN ('CONFIRMED', 'CHECKED_OUT', 'COMPLETED')
       ${inBranches('b.branch_id', branches)}
  )`;

/** Financial reports. Every figure is read from the records at the time of asking. */
@Injectable()
export class FinanceReportsService {
  constructor(private readonly tenantDb: TenantDb) {}

  summary(principal: Principal, query: FinanceSummaryQuery): Promise<FinanceSummary> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { timezone: true, currency: true },
      });
      const from = new Date(fromLocal(query.from, 0, tenant.timezone));
      const to = new Date(fromLocal(addLocalDays(query.to, 1), 0, tenant.timezone));
      const branches = branchesFor(principal, query.branchId);
      const T = Prisma.sql`${tenantId}::uuid`;

      const [byMethod, byDay, refunds, accounts, deposits, held, outstanding] = await Promise.all([
        tx.$queryRaw<{ method: PaymentMethod; amount: Decimal; count: bigint }[]>`
          SELECT method::text AS method, sum(amount) AS amount, count(*) AS count
            FROM payments
           WHERE tenant_id = ${T} AND status = 'SUCCEEDED'
             AND received_at >= ${from} AND received_at < ${to}
             ${inBranches('branch_id', branches)}
           GROUP BY method ORDER BY method`,
        tx.$queryRaw<{ date: string; amount: Decimal }[]>`
          SELECT to_char((received_at AT TIME ZONE ${tenant.timezone})::date, 'YYYY-MM-DD') AS date,
                 sum(amount) AS amount
            FROM payments
           WHERE tenant_id = ${T} AND status = 'SUCCEEDED'
             AND received_at >= ${from} AND received_at < ${to}
             ${inBranches('branch_id', branches)}
           GROUP BY 1 ORDER BY 1`,
        tx.$queryRaw<{ amount: Decimal | null; count: bigint }[]>`
          SELECT sum(r.amount) AS amount, count(*) AS count
            FROM refunds r
            JOIN bookings b ON b.tenant_id = r.tenant_id AND b.id = r.booking_id
           WHERE r.tenant_id = ${T} AND r.status = 'SUCCEEDED'
             AND r.processed_at >= ${from} AND r.processed_at < ${to}
             ${inBranches('b.branch_id', branches)}`,
        tx.$queryRaw<{ code: string; amount: Decimal }[]>`
          SELECT a.code, sum(l.credit - l.debit) AS amount
            FROM financial_ledger l
            JOIN ledger_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id
           WHERE l.tenant_id = ${T} AND l.posted_at >= ${from} AND l.posted_at < ${to}
             ${inBranches('l.branch_id', branches)}
           GROUP BY a.code`,
        tx.$queryRaw<{ type: string; amount: Decimal }[]>`
          SELECT m.type::text AS type, sum(m.amount) AS amount
            FROM deposit_movements m
            JOIN bookings b ON b.tenant_id = m.tenant_id AND b.id = m.booking_id
           WHERE m.tenant_id = ${T} AND m.created_at >= ${from} AND m.created_at < ${to}
             ${inBranches('b.branch_id', branches)}
           GROUP BY m.type`,
        tx.$queryRaw<{ amount: Decimal | null }[]>`
          SELECT sum(CASE WHEN m.type = 'COLLECTED' THEN m.amount ELSE -m.amount END) AS amount
            FROM deposit_movements m
            JOIN bookings b ON b.tenant_id = m.tenant_id AND b.id = m.booking_id
           WHERE m.tenant_id = ${T}
             ${inBranches('b.branch_id', branches)}`,
        tx.$queryRaw<{ amount: Decimal | null; count: bigint }[]>`
          ${outstandingRows(tenantId, branches)}
          SELECT sum(charges + deposit + extra) AS amount, count(*) AS count
            FROM owed WHERE charges + deposit + extra > 0`,
      ]);

      const account = (key: keyof typeof LEDGER_ACCOUNTS): Decimal =>
        accounts.find((row) => row.code === LEDGER_ACCOUNTS[key].code)?.amount ?? ZERO;
      const movement = (type: string) => deposits.find((row) => row.type === type)?.amount;
      const rental = account('RENTAL_REVENUE');
      const lateFees = account('LATE_FEES');
      const damages = account('DAMAGE_RECOVERIES');
      const services = account('SERVICE_REVENUE');

      return {
        from: query.from,
        to: query.to,
        timezone: tenant.timezone,
        currency: tenant.currency,
        collections: {
          total: money(byMethod.reduce((sum, row) => sum.plus(row.amount), ZERO)),
          byMethod: byMethod.map((row) => ({
            method: row.method,
            amount: money(row.amount),
            count: Number(row.count),
          })),
          byDay: byDay.map((row) => ({ date: row.date, amount: money(row.amount) })),
        },
        refunds: { total: money(refunds[0]?.amount), count: Number(refunds[0]?.count ?? 0) },
        revenue: {
          rental: money(rental),
          lateFees: money(lateFees),
          damages: money(damages),
          services: money(services),
          total: money(rental.plus(lateFees).plus(damages).plus(services)),
        },
        taxCollected: money(account('TAX_PAYABLE')),
        deposits: {
          collected: money(movement('COLLECTED')),
          deducted: money(movement('DEDUCTED')),
          refunded: money(movement('REFUNDED')),
          heldNow: money(held[0]?.amount),
        },
        outstanding: {
          total: money(outstanding[0]?.amount),
          bookings: Number(outstanding[0]?.count ?? 0),
        },
      };
    });
  }

  /** Bookings that still owe something, the longest overdue first. */
  outstanding(
    principal: Principal,
    query: OutstandingQuery,
  ): Promise<{ items: OutstandingRow[]; pagination: PaginationMeta }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const branches = branchesFor(principal, query.branchId);
      const search = query.q
        ? Prisma.sql`AND reference ILIKE ${`%${query.q.replace(/[\\%_]/g, '\\$&')}%`}`
        : Prisma.empty;
      const [count, rows] = await Promise.all([
        tx.$queryRaw<{ count: bigint }[]>`
          ${outstandingRows(tenantId, branches)}
          SELECT count(*) AS count FROM owed WHERE charges + deposit + extra > 0 ${search}`,
        tx.$queryRaw<
          {
            id: string;
            reference: string;
            status: BookingStatus;
            ends_at: Date;
            currency: string;
            branch_id: string;
            customer_id: string;
            charges: Decimal;
            deposit: Decimal;
            extra: Decimal;
          }[]
        >`
          ${outstandingRows(tenantId, branches)}
          SELECT * FROM owed WHERE charges + deposit + extra > 0 ${search}
           ORDER BY ends_at ASC, id ASC
           LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`,
      ]);
      const [branchRows, customers] = await Promise.all([
        tx.branch.findMany({
          where: { tenantId, id: { in: rows.map((row) => row.branch_id) } },
          select: { id: true, name: true },
        }),
        tx.customer.findMany({
          where: { tenantId, id: { in: rows.map((row) => row.customer_id) } },
          select: { id: true, type: true, firstName: true, lastName: true, companyName: true },
        }),
      ]);
      const total = Number(count[0]?.count ?? 0);
      return {
        items: rows.map((row) => {
          const customer = customers.find((each) => each.id === row.customer_id);
          return {
            booking: { id: row.id, reference: row.reference, status: row.status },
            customer: {
              id: row.customer_id,
              displayName: customer ? customerName(customer) : '',
            },
            branch: {
              id: row.branch_id,
              name: branchRows.find((each) => each.id === row.branch_id)?.name ?? '',
            },
            endsAt: row.ends_at.toISOString(),
            charges: money(row.charges),
            deposit: money(row.deposit),
            extraCharges: money(row.extra),
            total: money(row.charges.plus(row.deposit).plus(row.extra)),
            currency: row.currency,
          };
        }),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: totalPages(total, query.pageSize),
        },
      };
    });
  }

  /** Ledger entries, newest first, each with both of its sides. */
  ledger(
    principal: Principal,
    query: LedgerQuery,
  ): Promise<{ items: LedgerEntryInfo[]; pagination: PaginationMeta }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const filters = await this.ledgerFilters(tx, tenantId, principal, query);
      const account = query.accountCode
        ? Prisma.sql`HAVING bool_or(a.code = ${query.accountCode})`
        : Prisma.empty;
      const booking = query.bookingId
        ? Prisma.sql`AND l.booking_id = ${query.bookingId}::uuid`
        : Prisma.empty;
      const entries = Prisma.sql`
        SELECT l.entry_id, min(l.posted_at) AS posted_at
          FROM financial_ledger l
          JOIN ledger_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id
         WHERE l.tenant_id = ${tenantId}::uuid ${filters} ${booking}
         GROUP BY l.entry_id ${account}`;
      const [count, page] = await Promise.all([
        tx.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS count FROM (${entries}) AS e`,
        tx.$queryRaw<{ entry_id: string }[]>`
          ${entries}
          ORDER BY posted_at DESC, entry_id DESC
          LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`,
      ]);
      const ids = page.map((row) => row.entry_id);
      const lines = await tx.ledgerLine.findMany({
        where: { tenantId, entryId: { in: ids } },
        include: { account: { select: { code: true, name: true, type: true } } },
        orderBy: [{ debit: 'desc' }, { id: 'asc' }],
      });
      const bookings = await tx.booking.findMany({
        where: {
          tenantId,
          id: { in: lines.flatMap((line) => (line.bookingId ? [line.bookingId] : [])) },
        },
        select: { id: true, reference: true },
      });
      const total = Number(count[0]?.count ?? 0);
      return {
        items: ids.flatMap((entryId): LedgerEntryInfo[] => {
          const own = lines.filter((line) => line.entryId === entryId);
          const first = own[0];
          if (!first) return [];
          return [
            {
              entryId,
              postedAt: first.postedAt.toISOString(),
              description: first.description,
              sourceType: first.sourceType as LedgerSourceType,
              sourceId: first.sourceId,
              booking: bookings.find((each) => each.id === first.bookingId) ?? null,
              currency: first.currency,
              lines: own.map((line) => ({
                account: line.account,
                debit: money(line.debit),
                credit: money(line.credit),
              })),
            },
          ];
        }),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: totalPages(total, query.pageSize),
        },
      };
    });
  }

  /** Every account's total debits and credits. The two totals are always equal. */
  trialBalance(
    principal: Principal,
    query: Pick<LedgerQuery, 'from' | 'to'>,
  ): Promise<TrialBalance> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const filters = await this.ledgerFilters(tx, tenantId, principal, query);
      const [rows, tenant] = await Promise.all([
        tx.$queryRaw<
          { code: string; name: string; type: LedgerAccountType; debit: Decimal; credit: Decimal }[]
        >`
          SELECT a.code, a.name, a.type::text AS type,
                 coalesce(sum(l.debit), 0) AS debit, coalesce(sum(l.credit), 0) AS credit
            FROM ledger_accounts a
            LEFT JOIN financial_ledger l
              ON l.tenant_id = a.tenant_id AND l.account_id = a.id ${filters}
           WHERE a.tenant_id = ${tenantId}::uuid
           GROUP BY a.code, a.name, a.type
           ORDER BY a.code`,
        tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { currency: true } }),
      ]);
      const totalDebit = rows.reduce((sum, row) => sum.plus(row.debit), ZERO);
      const totalCredit = rows.reduce((sum, row) => sum.plus(row.credit), ZERO);
      return {
        currency: tenant.currency,
        accounts: rows.map((row) => ({
          code: row.code,
          name: row.name,
          type: row.type,
          debit: money(row.debit),
          credit: money(row.credit),
          balance: money(naturalBalance(row.type, row.debit, row.credit)),
        })),
        totalDebit: money(totalDebit),
        totalCredit: money(totalCredit),
        balanced: totalDebit.eq(totalCredit),
      };
    });
  }

  /** The period and branch conditions on ledger lines, as SQL on alias `l`. */
  private async ledgerFilters(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    query: Pick<LedgerQuery, 'from' | 'to'>,
  ): Promise<Prisma.Sql> {
    const tenant = await tx.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { timezone: true },
    });
    const from = query.from
      ? Prisma.sql`AND l.posted_at >= ${new Date(fromLocal(query.from, 0, tenant.timezone))}`
      : Prisma.empty;
    const to = query.to
      ? Prisma.sql`AND l.posted_at < ${new Date(fromLocal(addLocalDays(query.to, 1), 0, tenant.timezone))}`
      : Prisma.empty;
    return Prisma.sql`${from} ${to} ${inBranches('l.branch_id', branchesFor(principal, undefined))}`;
  }
}
