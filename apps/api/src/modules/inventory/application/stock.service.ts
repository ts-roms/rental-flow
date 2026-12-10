import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import type { BalanceInfo, MovementInfo, PaginationMeta } from '@rentflow/types';
import {
  totalPages,
  type BalanceQuery,
  type MovementQuery,
  type StockAdjustInput,
  type StockAvailabilityInput,
  type StockReceiveInput,
  type StockTransferInput,
  type StockWriteOffInput,
} from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { stockInUse } from '../../bookings/application/allocation.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import {
  branchScope,
  invalid,
  notFound,
  requireBranch,
  requireProductOfModel,
  requireVariant,
  inUse,
} from '../../catalog/application/catalog.support.js';
import { movementInclude, toMovements } from './inventory.support.js';

const balanceInclude = {
  product: { select: { id: true, name: true, sku: true } },
  variant: { select: { id: true, name: true } },
  branch: { select: { id: true, name: true } },
} as const;

type BalanceRow = Prisma.InventoryBalanceGetPayload<{ include: typeof balanceInclude }>;

const toInfo = (row: BalanceRow): BalanceInfo => ({
  id: row.id,
  product: row.product,
  variant: row.variant,
  branch: row.branch,
  quantityTotal: row.quantityTotal,
  quantityUnavailable: row.quantityUnavailable,
  quantityRentable: row.quantityTotal - row.quantityUnavailable,
});

interface StockKey {
  productId: string;
  variantId: string | null;
  branchId: string;
}

interface Locked {
  id: string;
  quantityTotal: number;
  quantityUnavailable: number;
}

const units = (count: number) => `${count} ${count === 1 ? 'unit' : 'units'}`;

/**
 * Counted stock. Every change locks the balance row first, so simultaneous
 * changes apply one after the other and a count can never go negative; a
 * CHECK constraint holds the same rule in the database. Every change also
 * writes a movement in the same transaction: the balance is always the sum of
 * its movements.
 *
 * Phase 6 adds one more rule here: units allocated to bookings cannot be
 * removed or held back for the booked period.
 */
/** Later than any booking: used to look at everything still to come. */
const FAR_FUTURE = new Date('9999-01-01T00:00:00Z');

@Injectable()
export class StockService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
  ) {}

  balances(
    principal: Principal,
    query: BalanceQuery,
  ): Promise<{ items: BalanceInfo[]; pagination: PaginationMeta }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const where: Prisma.InventoryBalanceWhereInput = {
        tenantId,
        AND: [branchScope(principal), query.branchId ? { branchId: query.branchId } : {}],
        ...(query.productId ? { productId: query.productId } : {}),
        ...(query.q
          ? {
              product: {
                OR: [
                  { name: { contains: query.q, mode: 'insensitive' } },
                  { sku: { contains: query.q, mode: 'insensitive' } },
                ],
              },
            }
          : {}),
      };
      const [total, rows] = await Promise.all([
        tx.inventoryBalance.count({ where }),
        tx.inventoryBalance.findMany({
          where,
          include: balanceInclude,
          orderBy: [{ product: { name: 'asc' } }, { branch: { name: 'asc' } }, { id: 'asc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      return { items: rows.map(toInfo), pagination: this.page(query, total) };
    });
  }

  movements(
    principal: Principal,
    query: MovementQuery,
  ): Promise<{ items: MovementInfo[]; pagination: PaginationMeta }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const where: Prisma.InventoryMovementWhereInput = {
        tenantId,
        AND: [branchScope(principal), query.branchId ? { branchId: query.branchId } : {}],
        ...(query.productId ? { productId: query.productId } : {}),
        ...(query.assetId ? { assetId: query.assetId } : {}),
        ...(query.type ? { type: query.type } : {}),
      };
      const [total, rows] = await Promise.all([
        tx.inventoryMovement.count({ where }),
        tx.inventoryMovement.findMany({
          where,
          include: movementInclude,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      return { items: await toMovements(tx, rows), pagination: this.page(query, total) };
    });
  }

  receive(principal: Principal, input: StockReceiveInput): Promise<BalanceInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      await this.checkKey(tx, tenantId, principal, input, true);
      const balance = await this.lock(tx, tenantId, input, true);
      return this.apply(tx, tenantId, principal, input, balance, {
        type: 'RECEIPT',
        quantityDelta: input.quantity,
        reason: input.reason,
      });
    });
  }

  /** Sets the total to what was counted and records the difference. */
  adjust(principal: Principal, input: StockAdjustInput): Promise<BalanceInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      await this.checkKey(tx, tenantId, principal, input, false);
      const balance = await this.lock(tx, tenantId, input, true);
      if (input.countedTotal < balance.quantityUnavailable) {
        throw invalid(
          'countedTotal',
          `${units(balance.quantityUnavailable)} are held back from renting. Return or write them off first.`,
        );
      }
      const delta = input.countedTotal - balance.quantityTotal;
      if (delta === 0) return this.read(tx, tenantId, balance.id);
      return this.apply(tx, tenantId, principal, input, balance, {
        type: 'ADJUSTMENT',
        quantityDelta: delta,
        reason: input.reason,
      });
    });
  }

  writeOff(principal: Principal, input: StockWriteOffInput): Promise<BalanceInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      await this.checkKey(tx, tenantId, principal, input, false);
      const balance = await this.lock(tx, tenantId, input, false);
      const pool = input.fromUnavailable
        ? balance.quantityUnavailable
        : balance.quantityTotal - balance.quantityUnavailable;
      if (input.quantity > pool) {
        throw invalid(
          'quantity',
          input.fromUnavailable
            ? `Only ${units(pool)} are held back`
            : `Only ${units(pool)} are in rentable stock`,
        );
      }
      return this.apply(tx, tenantId, principal, input, balance, {
        type: 'WRITE_OFF',
        quantityDelta: -input.quantity,
        unavailableDelta: input.fromUnavailable ? -input.quantity : 0,
        reason: input.reason,
      });
    });
  }

  /** Moves rentable units between branches. Returns the balance of the branch they left. */
  transfer(principal: Principal, input: StockTransferInput): Promise<BalanceInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const from = { ...input, branchId: input.fromBranchId };
      const to = { ...input, branchId: input.toBranchId };
      await requireProductOfModel(tx, tenantId, input.productId, 'QUANTITY', 'productId', true);
      await requireVariant(tx, tenantId, input.productId, input.variantId, 'variantId', true);
      await requireBranch(tx, tenantId, principal, input.fromBranchId, 'fromBranchId');
      await requireBranch(tx, tenantId, principal, input.toBranchId, 'toBranchId');

      // Two opposite transfers at once must take the two locks in the same order.
      const sourceFirst = input.fromBranchId < input.toBranchId;
      let source: Locked;
      let target: Locked;
      if (sourceFirst) {
        source = await this.lock(tx, tenantId, from, false);
        target = await this.lock(tx, tenantId, to, true);
      } else {
        target = await this.lock(tx, tenantId, to, true);
        source = await this.lock(tx, tenantId, from, false);
      }
      const rentable = source.quantityTotal - source.quantityUnavailable;
      if (input.quantity > rentable) {
        throw invalid('quantity', `Only ${units(rentable)} can be moved from this branch`);
      }
      const transferId = randomUUID();
      await this.apply(tx, tenantId, principal, to, target, {
        type: 'TRANSFER_IN',
        quantityDelta: input.quantity,
        reason: input.reason,
        transferId,
      });
      return this.apply(tx, tenantId, principal, from, source, {
        type: 'TRANSFER_OUT',
        quantityDelta: -input.quantity,
        reason: input.reason,
        transferId,
      });
    });
  }

  /** Holds units back from renting, or returns held-back units to renting. */
  setAvailability(principal: Principal, input: StockAvailabilityInput): Promise<BalanceInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      await this.checkKey(tx, tenantId, principal, input, false);
      const balance = await this.lock(tx, tenantId, input, false);
      const pool = input.available
        ? balance.quantityUnavailable
        : balance.quantityTotal - balance.quantityUnavailable;
      if (input.quantity > pool) {
        throw invalid(
          'quantity',
          input.available
            ? `Only ${units(pool)} are held back`
            : `Only ${units(pool)} are rentable`,
        );
      }
      return this.apply(tx, tenantId, principal, input, balance, {
        type: input.available ? 'MARK_AVAILABLE' : 'MARK_UNAVAILABLE',
        unavailableDelta: input.available ? -input.quantity : input.quantity,
        reason: input.reason,
      });
    });
  }

  // --- Internals -------------------------------------------------------------------

  private async checkKey(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    key: StockKey,
    adding: boolean,
  ): Promise<void> {
    // Stock of an archived product or inactive variant can still be counted,
    // moved, and written off; it just cannot grow.
    await requireProductOfModel(tx, tenantId, key.productId, 'QUANTITY', 'productId', !adding);
    await requireVariant(tx, tenantId, key.productId, key.variantId, 'variantId', !adding);
    await requireBranch(tx, tenantId, principal, key.branchId);
  }

  /**
   * Returns the balance row for a product, variant, and branch, locked until
   * the transaction ends. With `create`, a missing row is created at zero;
   * the insert is a no-op when another transaction created it first.
   */
  private async lock(
    tx: TenantTx,
    tenantId: string,
    key: StockKey,
    create: boolean,
  ): Promise<Locked> {
    if (create) {
      await tx.$executeRaw`
        INSERT INTO inventory_balances (tenant_id, product_id, variant_id, branch_id, updated_at)
        VALUES (${tenantId}::uuid, ${key.productId}::uuid, ${key.variantId}::uuid, ${key.branchId}::uuid, now())
        ON CONFLICT (tenant_id, product_id, variant_id, branch_id) DO NOTHING`;
    }
    const rows = await tx.$queryRaw<Locked[]>`
      SELECT id, quantity_total AS "quantityTotal", quantity_unavailable AS "quantityUnavailable"
        FROM inventory_balances
       WHERE tenant_id = ${tenantId}::uuid AND product_id = ${key.productId}::uuid
         AND branch_id = ${key.branchId}::uuid
         AND variant_id IS NOT DISTINCT FROM ${key.variantId}::uuid
         FOR UPDATE`;
    const row = rows[0];
    if (!row) throw invalid('quantity', 'This branch holds no stock of this product');
    return row;
  }

  private async apply(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    key: StockKey,
    balance: Locked,
    change: {
      type: Prisma.InventoryMovementCreateManyInput['type'];
      quantityDelta?: number;
      unavailableDelta?: number;
      reason: string;
      transferId?: string;
    },
  ): Promise<BalanceInfo> {
    const quantityDelta = change.quantityDelta ?? 0;
    const unavailableDelta = change.unavailableDelta ?? 0;
    if (quantityDelta - unavailableDelta < 0) {
      // Fewer rentable units: bookings already made must still fit.
      const rentable =
        balance.quantityTotal + quantityDelta - (balance.quantityUnavailable + unavailableDelta);
      const booked = await stockInUse(tx, tenantId, balance.id, new Date(), FAR_FUTURE);
      if (booked > rentable) {
        throw inUse(
          `Bookings need ${booked} of these at once and this would leave ${Math.max(0, rentable)}. Move or cancel bookings first.`,
        );
      }
    }
    await tx.inventoryBalance.updateMany({
      where: { tenantId, id: balance.id },
      data: {
        quantityTotal: { increment: quantityDelta },
        quantityUnavailable: { increment: unavailableDelta },
      },
    });
    await tx.inventoryMovement.create({
      data: {
        tenantId,
        type: change.type,
        productId: key.productId,
        variantId: key.variantId,
        branchId: key.branchId,
        quantityDelta,
        unavailableDelta,
        transferId: change.transferId ?? null,
        reason: change.reason,
        performedById: principal.userId,
      },
    });
    await this.audit.record(tx, {
      action: `stock.${change.type.toLowerCase()}`,
      entityType: 'inventory_balance',
      entityId: balance.id,
      metadata: {
        productId: key.productId,
        variantId: key.variantId,
        branchId: key.branchId,
        quantityDelta,
        unavailableDelta,
        reason: change.reason,
      },
    });
    return this.read(tx, tenantId, balance.id);
  }

  private async read(tx: TenantTx, tenantId: string, id: string): Promise<BalanceInfo> {
    const row = await tx.inventoryBalance.findFirst({
      where: { tenantId, id },
      include: balanceInclude,
    });
    if (!row) throw notFound('stock record');
    return toInfo(row);
  }

  private page(query: { page: number; pageSize: number }, total: number): PaginationMeta {
    return {
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: totalPages(total, query.pageSize),
    };
  }
}
