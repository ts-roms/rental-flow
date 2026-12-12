import { Injectable } from '@nestjs/common';
import { Decimal, Prisma, ZERO } from '@rentflow/database';
import type { InventoryDashboard } from '@rentflow/types';
import type { InventoryDashboardQuery } from '@rentflow/validation';
import { TenantDb } from '../../../common/database/tenant-db.service.js';
import type { Principal } from '../../../common/http/request-context.js';
import { fromLocal, toLocal } from '../../pricing/domain/zoned-time.js';
import { movementInclude, toMovements } from './inventory.support.js';

type Sql = Prisma.Sql;

/** One product at one branch: how many units it has and what state they are in. */
interface UnitRow {
  product_id: string;
  branch_id: string;
  units: bigint;
  out: bigint;
  in_use: bigint;
  value: Prisma.Decimal | null;
  unvalued: bigint;
}

const LIST_SIZE = 5;
/** A product is short of units when this share or less of them is free. */
const LOW_SHARE = 1 / 3;
const TOP_PRODUCT_DAYS = 30;

/** "2026-12" moved by a number of months. */
function addMonths(month: string, count: number): string {
  const [year, index] = month.split('-').map(Number) as [number, number];
  const date = new Date(Date.UTC(year, index - 1 + count, 1));
  return date.toISOString().slice(0, 7);
}

/**
 * The figures on the inventory dashboard, all read from the business's own
 * records at the moment of asking. Nothing here is stored.
 */
@Injectable()
export class InventoryDashboardService {
  constructor(private readonly tenantDb: TenantDb) {}

  dashboard(principal: Principal, query: InventoryDashboardQuery): Promise<InventoryDashboard> {
    const branches = principal.branchIds ? [...principal.branchIds] : null;
    const inBranches = (column: string): Sql =>
      branches === null
        ? Prisma.empty
        : Prisma.sql`AND ${Prisma.raw(column)} = ANY(${branches}::uuid[])`;

    return this.tenantDb.run(async (tx, tenantId) => {
      const T = Prisma.sql`${tenantId}::uuid`;
      const now = new Date();
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { timezone: true, currency: true },
      });
      const thisMonth = toLocal(now, tenant.timezone).date.slice(0, 7);
      const firstMonth = addMonths(thisMonth, -(query.months - 1));
      const seriesStart = new Date(fromLocal(`${firstMonth}-01`, 0, tenant.timezone));

      // What bookings hold at this moment, and what is out with a customer
      // (a late return has no allocation left for now, but is still out).
      const held = Prisma.sql`
        WITH alloc AS (
          SELECT asset_id, resource_id, balance_id, sum(quantity)::int AS qty
            FROM booking_allocations
           WHERE tenant_id = ${T} AND active AND kind <> 'BLOCK'
             AND starts_at <= ${now} AND ends_at > ${now}
           GROUP BY 1, 2, 3
        ), rented AS (
          SELECT ri.asset_id, ri.resource_id, ri.balance_id, sum(ri.quantity)::int AS qty
            FROM rental_items ri
            JOIN rental_transactions r ON r.tenant_id = ri.tenant_id AND r.id = ri.rental_id
           WHERE ri.tenant_id = ${T} AND r.status = 'ACTIVE'
           GROUP BY 1, 2, 3
        )`;

      const unitRows = await tx.$queryRaw<UnitRow[]>`
        ${held}
        SELECT a.product_id, a.branch_id,
               count(*) AS units,
               count(*) FILTER (WHERE a.operational_status <> 'AVAILABLE') AS out,
               count(*) FILTER (
                 WHERE a.operational_status = 'AVAILABLE'
                   AND (EXISTS (SELECT 1 FROM alloc WHERE alloc.asset_id = a.id)
                     OR EXISTS (SELECT 1 FROM rented WHERE rented.asset_id = a.id))
               ) AS in_use,
               sum(coalesce(a.replacement_value, p.replacement_value)) AS value,
               count(*) FILTER (
                 WHERE coalesce(a.replacement_value, p.replacement_value) IS NULL
               ) AS unvalued
          FROM assets a
          JOIN rental_products p ON p.tenant_id = a.tenant_id AND p.id = a.product_id
         WHERE a.tenant_id = ${T} AND a.operational_status <> 'RETIRED'
           ${inBranches('a.branch_id')}
         GROUP BY 1, 2
        UNION ALL
        SELECT s.product_id, s.branch_id,
               count(*),
               count(*) FILTER (WHERE s.status = 'MAINTENANCE'),
               count(*) FILTER (
                 WHERE s.status = 'ACTIVE'
                   AND (EXISTS (SELECT 1 FROM alloc WHERE alloc.resource_id = s.id)
                     OR EXISTS (SELECT 1 FROM rented WHERE rented.resource_id = s.id))
               ),
               sum(p.replacement_value),
               count(*) FILTER (WHERE p.replacement_value IS NULL)
          FROM bookable_resources s
          JOIN rental_products p ON p.tenant_id = s.tenant_id AND p.id = s.product_id
         WHERE s.tenant_id = ${T} AND s.status <> 'INACTIVE'
           ${inBranches('s.branch_id')}
         GROUP BY 1, 2
        UNION ALL
        SELECT b.product_id, b.branch_id,
               sum(b.quantity_total),
               sum(b.quantity_unavailable),
               sum(least(
                 greatest(b.quantity_total - b.quantity_unavailable, 0),
                 greatest(
                   coalesce((SELECT qty FROM alloc WHERE alloc.balance_id = b.id), 0),
                   coalesce((SELECT qty FROM rented WHERE rented.balance_id = b.id), 0)
                 )
               )),
               sum(b.quantity_total * p.replacement_value),
               sum(b.quantity_total) FILTER (WHERE p.replacement_value IS NULL)
          FROM inventory_balances b
          JOIN rental_products p ON p.tenant_id = b.tenant_id AND p.id = b.product_id
         WHERE b.tenant_id = ${T} AND b.quantity_total > 0
           ${inBranches('b.branch_id')}
         GROUP BY 1, 2`;

      const [products, branchRows, productCount, monthly, booked, outUnits, recent] =
        await Promise.all([
          tx.rentalProduct.findMany({
            where: { tenantId, id: { in: [...new Set(unitRows.map((row) => row.product_id))] } },
            select: {
              id: true,
              name: true,
              sku: true,
              category: { select: { id: true, name: true } },
            },
          }),
          tx.branch.findMany({
            where: {
              tenantId,
              status: 'ACTIVE',
              ...(branches ? { id: { in: branches } } : {}),
            },
            select: { id: true, name: true },
            orderBy: { name: 'asc' },
          }),
          tx.rentalProduct.count({ where: { tenantId, status: { not: 'ARCHIVED' } } }),
          // Units that joined or left the inventory, by month in the business's
          // time zone. Transfers move units between branches and are neither.
          tx.$queryRaw<{ month: string; added: bigint; removed: bigint }[]>`
            SELECT to_char(created_at AT TIME ZONE ${tenant.timezone}, 'YYYY-MM') AS month,
                   coalesce(sum(CASE
                     WHEN type = 'ASSET_REGISTERED' THEN 1
                     WHEN type = 'RECEIPT' THEN abs(quantity_delta)
                     WHEN type = 'ADJUSTMENT' AND quantity_delta > 0 THEN quantity_delta
                     ELSE 0 END), 0) AS added,
                   coalesce(sum(CASE
                     WHEN type = 'ASSET_RETIRED' THEN 1
                     WHEN type = 'WRITE_OFF' THEN abs(quantity_delta)
                     WHEN type = 'ADJUSTMENT' AND quantity_delta < 0 THEN -quantity_delta
                     ELSE 0 END), 0) AS removed
              FROM inventory_movements
             WHERE tenant_id = ${T} AND created_at >= ${seriesStart}
               ${inBranches('branch_id')}
             GROUP BY 1`,
          // Rental demand is booking information, so only for those who may read bookings.
          principal.permissions.has('bookings.read')
            ? tx.$queryRaw<{ product_id: string; name: string; booked: bigint }[]>`
                SELECT bi.product_id, p.name, sum(bi.quantity) AS booked
                  FROM booking_items bi
                  JOIN bookings b ON b.tenant_id = bi.tenant_id AND b.id = bi.booking_id
                  JOIN rental_products p ON p.tenant_id = bi.tenant_id AND p.id = bi.product_id
                 WHERE bi.tenant_id = ${T}
                   AND b.status IN ('CONFIRMED', 'CHECKED_OUT', 'COMPLETED')
                   AND b.created_at >= ${new Date(now.getTime() - TOP_PRODUCT_DAYS * 86_400_000)}
                   ${inBranches('b.branch_id')}
                 GROUP BY 1, 2
                 ORDER BY booked DESC, p.name
                 LIMIT ${LIST_SIZE}`
            : null,
          tx.$queryRaw<
            {
              kind: 'ASSET' | 'RESOURCE';
              id: string;
              label: string;
              product_name: string;
              branch_name: string;
              status: string;
              since: Date;
            }[]
          >`
            SELECT * FROM (
              SELECT 'ASSET' AS kind, a.id, a.asset_tag AS label, p.name AS product_name,
                     br.name AS branch_name, a.operational_status::text AS status,
                     a.updated_at AS since
                FROM assets a
                JOIN rental_products p ON p.tenant_id = a.tenant_id AND p.id = a.product_id
                JOIN branches br ON br.tenant_id = a.tenant_id AND br.id = a.branch_id
               WHERE a.tenant_id = ${T}
                 AND a.operational_status IN ('MAINTENANCE', 'DAMAGED', 'LOST')
                 ${inBranches('a.branch_id')}
              UNION ALL
              SELECT 'RESOURCE', s.id, s.name, p.name, br.name, s.status::text, s.updated_at
                FROM bookable_resources s
                JOIN rental_products p ON p.tenant_id = s.tenant_id AND p.id = s.product_id
                JOIN branches br ON br.tenant_id = s.tenant_id AND br.id = s.branch_id
               WHERE s.tenant_id = ${T} AND s.status = 'MAINTENANCE'
                 ${inBranches('s.branch_id')}
            ) unit
            ORDER BY since DESC
            LIMIT ${LIST_SIZE}`,
          tx.inventoryMovement.findMany({
            where: { tenantId, ...(branches ? { branchId: { in: branches } } : {}) },
            include: movementInclude,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: LIST_SIZE,
          }),
        ]);

      // Roll the product-at-branch rows up three ways.
      interface Tally {
        units: number;
        inUse: number;
        outOfService: number;
      }
      const tally = (): Tally => ({ units: 0, inUse: 0, outOfService: 0 });
      const add = (to: Tally, row: UnitRow) => {
        const units = Number(row.units);
        const out = Math.min(Number(row.out), units);
        to.units += units;
        to.outOfService += out;
        to.inUse += Math.min(Number(row.in_use), units - out);
      };
      const total = tally();
      const byProduct = new Map<string, Tally>();
      const byBranch = new Map<string, Tally>();
      let value: Decimal = ZERO;
      let unvalued = 0;
      for (const row of unitRows) {
        add(total, row);
        add(
          byProduct.get(row.product_id) ??
            byProduct.set(row.product_id, tally()).get(row.product_id)!,
          row,
        );
        add(
          byBranch.get(row.branch_id) ?? byBranch.set(row.branch_id, tally()).get(row.branch_id)!,
          row,
        );
        if (row.value !== null) value = value.plus(new Decimal(row.value.toString()));
        unvalued += Number(row.unvalued ?? 0);
      }
      const free = (t: Tally) => Math.max(0, t.units - t.inUse - t.outOfService);

      const productInfo = new Map(products.map((product) => [product.id, product]));
      const byCategory = new Map<string, { id: string; name: string; units: number }>();
      for (const [productId, counts] of byProduct) {
        const category = productInfo.get(productId)?.category;
        if (!category) continue;
        const entry = byCategory.get(category.id) ?? { ...category, units: 0 };
        entry.units += counts.units;
        byCategory.set(category.id, entry);
      }

      const lowAvailability = [...byProduct]
        .map(([id, counts]) => ({
          id,
          name: productInfo.get(id)?.name ?? '',
          sku: productInfo.get(id)?.sku ?? null,
          units: counts.units,
          available: free(counts),
        }))
        .filter((row) => row.units > 0 && row.available / row.units <= LOW_SHARE)
        .sort(
          (a, b) =>
            a.available / a.units - b.available / b.units ||
            b.units - a.units ||
            a.name.localeCompare(b.name),
        );

      const months = new Map(monthly.map((row) => [row.month, row]));
      const movement = Array.from({ length: query.months }, (_, index) => {
        const month = addMonths(firstMonth, index);
        const row = months.get(month);
        return { month, added: Number(row?.added ?? 0), removed: Number(row?.removed ?? 0) };
      });

      return {
        currency: tenant.currency,
        timezone: tenant.timezone,
        generatedAt: now.toISOString(),
        totals: {
          products: productCount,
          branches: branchRows.length,
          units: total.units,
          available: free(total),
          inUse: total.inUse,
          outOfService: total.outOfService,
          value: value.toFixed(2),
          unvalued,
        },
        movement,
        byCategory: [...byCategory.values()].sort(
          (a, b) => b.units - a.units || a.name.localeCompare(b.name),
        ),
        byBranch: branchRows.map((branch) => {
          const counts = byBranch.get(branch.id) ?? tally();
          return { ...branch, ...counts, available: free(counts) };
        }),
        topProducts:
          booked?.map((row) => ({
            id: row.product_id,
            name: row.name,
            booked: Number(row.booked),
            units: byProduct.get(row.product_id)?.units ?? 0,
          })) ?? null,
        topProductDays: TOP_PRODUCT_DAYS,
        lowAvailability: {
          total: lowAvailability.length,
          items: lowAvailability.slice(0, LIST_SIZE),
        },
        outOfService: outUnits.map((unit) => ({
          kind: unit.kind,
          id: unit.id,
          label: unit.label,
          productName: unit.product_name,
          branchName: unit.branch_name,
          status: unit.status as InventoryDashboard['outOfService'][number]['status'],
          since: unit.since.toISOString(),
        })),
        recentMovements: await toMovements(tx, recent),
      };
    });
  }
}
