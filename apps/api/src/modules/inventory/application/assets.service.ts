import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import type { AssetDetail, AssetInfo, PaginationMeta } from '@rentflow/types';
import {
  ASSET_SORT_FIELDS,
  parseSort,
  totalPages,
  type AssetConditionInput,
  type AssetQuery,
  type AssetRetireInput,
  type AssetStatusInput,
  type AssetTransferInput,
  type CreateAssetInput,
  type UpdateAssetInput,
} from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { assertNotBooked } from '../../bookings/application/allocation.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import {
  applicableDefinitions,
  asJson,
  branchScope,
  checkAttributes,
  conflict,
  invalid,
  money,
  notFound,
  readValues,
  requireBranch,
  requireProductOfModel,
  requireVariant,
} from '../../catalog/application/catalog.support.js';
import { movementInclude, toMovements, userNames } from './inventory.support.js';

const infoInclude = {
  product: { select: { id: true, name: true, categoryId: true } },
  variant: { select: { id: true, name: true } },
  branch: { select: { id: true, name: true } },
} as const;

type AssetRow = Prisma.AssetGetPayload<{ include: typeof infoInclude }>;

const toInfo = (row: AssetRow): AssetInfo => ({
  id: row.id,
  assetTag: row.assetTag,
  serialNumber: row.serialNumber,
  barcode: row.barcode,
  product: { id: row.product.id, name: row.product.name },
  variant: row.variant,
  branch: row.branch,
  condition: row.condition,
  operationalStatus: row.operationalStatus,
  updatedAt: row.updatedAt.toISOString(),
});

const day = (value: Date | null): string | null =>
  value ? value.toISOString().slice(0, 10) : null;

@Injectable()
export class AssetsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
  ) {}

  list(
    principal: Principal,
    query: AssetQuery,
  ): Promise<{ items: AssetInfo[]; pagination: PaginationMeta }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const where: Prisma.AssetWhereInput = {
        tenantId,
        AND: [branchScope(principal), query.branchId ? { branchId: query.branchId } : {}],
        ...(query.productId ? { productId: query.productId } : {}),
        ...(query.status ? { operationalStatus: query.status } : {}),
        ...(query.condition ? { condition: query.condition } : {}),
        ...(query.q
          ? {
              OR: [
                { assetTag: { contains: query.q, mode: 'insensitive' } },
                { serialNumber: { contains: query.q, mode: 'insensitive' } },
                { barcode: { contains: query.q, mode: 'insensitive' } },
                { product: { name: { contains: query.q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      };
      const sort = parseSort(query.sort, ASSET_SORT_FIELDS);
      const orderBy: Prisma.AssetOrderByWithRelationInput[] = [
        ...sort.map((term) => ({ [term.field]: term.direction })),
        ...(sort.length === 0 ? [{ assetTag: 'asc' as const }] : []),
        { id: 'asc' },
      ];
      const [total, rows] = await Promise.all([
        tx.asset.count({ where }),
        tx.asset.findMany({
          where,
          include: infoInclude,
          orderBy,
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      return {
        items: rows.map(toInfo),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: totalPages(total, query.pageSize),
        },
      };
    });
  }

  get(principal: Principal, id: string): Promise<AssetDetail> {
    return this.tenantDb.run((tx, tenantId) => this.detail(tx, tenantId, principal, id));
  }

  create(principal: Principal, input: CreateAssetInput): Promise<AssetDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const product = await requireProductOfModel(tx, tenantId, input.productId, 'SERIALIZED');
      await requireVariant(tx, tenantId, input.productId, input.variantId);
      await requireBranch(tx, tenantId, principal, input.branchId);
      await this.assertTagFree(tx, tenantId, input.assetTag, null);
      const definitions = await applicableDefinitions(tx, tenantId, product.categoryId);
      const attributes = checkAttributes(definitions, 'ASSET', input.attributes);

      const row = await tx.asset.create({
        data: {
          tenantId,
          productId: input.productId,
          variantId: input.variantId,
          branchId: input.branchId,
          assetTag: input.assetTag,
          serialNumber: input.serialNumber,
          barcode: input.barcode,
          condition: input.condition,
          purchaseDate: input.purchaseDate ? new Date(`${input.purchaseDate}T00:00:00.000Z`) : null,
          purchaseCost: input.purchaseCost,
          replacementValue: input.replacementValue,
          notes: input.notes,
          attributes: asJson(attributes),
        },
      });
      await tx.assetConditionLog.create({
        data: {
          tenantId,
          assetId: row.id,
          condition: input.condition,
          notes: 'Registered',
          recordedById: principal.userId,
        },
      });
      await tx.inventoryMovement.create({
        data: {
          tenantId,
          type: 'ASSET_REGISTERED',
          productId: input.productId,
          variantId: input.variantId,
          assetId: row.id,
          branchId: input.branchId,
          quantityDelta: 1,
          performedById: principal.userId,
        },
      });
      await this.audit.record(tx, {
        action: 'asset.registered',
        entityType: 'asset',
        entityId: row.id,
        metadata: { assetTag: row.assetTag, productId: row.productId, branchId: row.branchId },
      });
      return this.detail(tx, tenantId, principal, row.id);
    });
  }

  update(principal: Principal, id: string, input: UpdateAssetInput): Promise<AssetDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.lock(tx, tenantId, principal, id);
      this.assertNotRetired(current);
      if (input.variantId !== current.variantId) {
        await requireVariant(tx, tenantId, current.productId, input.variantId);
      }
      if (input.assetTag !== current.assetTag) {
        await this.assertTagFree(tx, tenantId, input.assetTag, id);
      }
      const definitions = await applicableDefinitions(tx, tenantId, current.product.categoryId);
      const attributes = checkAttributes(definitions, 'ASSET', input.attributes);
      await tx.asset.updateMany({
        where: { tenantId, id },
        data: {
          assetTag: input.assetTag,
          serialNumber: input.serialNumber,
          barcode: input.barcode,
          variantId: input.variantId,
          purchaseDate: input.purchaseDate ? new Date(`${input.purchaseDate}T00:00:00.000Z`) : null,
          purchaseCost: input.purchaseCost,
          replacementValue: input.replacementValue,
          notes: input.notes,
          attributes: asJson(attributes),
        },
      });
      await this.audit.record(tx, {
        action: 'asset.updated',
        entityType: 'asset',
        entityId: id,
        metadata: { assetTag: input.assetTag },
      });
      return this.detail(tx, tenantId, principal, id);
    });
  }

  setStatus(principal: Principal, id: string, input: AssetStatusInput): Promise<AssetDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.lock(tx, tenantId, principal, id);
      this.assertNotRetired(current);
      if (current.operationalStatus !== input.status) {
        await tx.asset.updateMany({
          where: { tenantId, id },
          data: { operationalStatus: input.status },
        });
        await tx.inventoryMovement.create({
          data: {
            tenantId,
            type: 'ASSET_STATUS_CHANGED',
            productId: current.productId,
            variantId: current.variantId,
            assetId: id,
            branchId: current.branchId,
            reason: input.reason,
            details: { from: current.operationalStatus, to: input.status },
            performedById: principal.userId,
          },
        });
        await this.audit.record(tx, {
          action: 'asset.status_changed',
          entityType: 'asset',
          entityId: id,
          metadata: { from: current.operationalStatus, to: input.status, reason: input.reason },
        });
      }
      return this.detail(tx, tenantId, principal, id);
    });
  }

  /**
   * Records the physical condition. This does not change whether the asset
   * can be rented: that is its operational status, set separately.
   */
  recordCondition(
    principal: Principal,
    id: string,
    input: AssetConditionInput,
  ): Promise<AssetDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.lock(tx, tenantId, principal, id);
      this.assertNotRetired(current);
      await tx.asset.updateMany({ where: { tenantId, id }, data: { condition: input.condition } });
      await tx.assetConditionLog.create({
        data: {
          tenantId,
          assetId: id,
          condition: input.condition,
          notes: input.notes,
          recordedById: principal.userId,
        },
      });
      await this.audit.record(tx, {
        action: 'asset.condition_recorded',
        entityType: 'asset',
        entityId: id,
        metadata: { from: current.condition, to: input.condition },
      });
      return this.detail(tx, tenantId, principal, id);
    });
  }

  transfer(principal: Principal, id: string, input: AssetTransferInput): Promise<AssetDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.lock(tx, tenantId, principal, id);
      await assertNotBooked(tx, tenantId, { assetId: id }, 'move it to another branch');
      this.assertNotRetired(current);
      if (input.branchId === current.branchId) {
        throw invalid('branchId', 'The asset is already at this branch');
      }
      await requireBranch(tx, tenantId, principal, input.branchId);
      const transferId = randomUUID();
      const movement = {
        tenantId,
        productId: current.productId,
        variantId: current.variantId,
        assetId: id,
        transferId,
        reason: input.reason,
        performedById: principal.userId,
      };
      await tx.asset.updateMany({ where: { tenantId, id }, data: { branchId: input.branchId } });
      await tx.inventoryMovement.createMany({
        data: [
          { ...movement, type: 'TRANSFER_OUT', branchId: current.branchId, quantityDelta: -1 },
          { ...movement, type: 'TRANSFER_IN', branchId: input.branchId, quantityDelta: 1 },
        ],
      });
      await this.audit.record(tx, {
        action: 'asset.transferred',
        entityType: 'asset',
        entityId: id,
        metadata: { from: current.branchId, to: input.branchId, reason: input.reason },
      });
      return this.detail(tx, tenantId, principal, id);
    });
  }

  retire(principal: Principal, id: string, input: AssetRetireInput): Promise<AssetDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.lock(tx, tenantId, principal, id);
      this.assertNotRetired(current);
      await assertNotBooked(tx, tenantId, { assetId: id }, 'retire it');
      await tx.asset.updateMany({
        where: { tenantId, id },
        data: {
          operationalStatus: 'RETIRED',
          retiredAt: new Date(),
          retirementReason: input.reason,
        },
      });
      await tx.inventoryMovement.create({
        data: {
          tenantId,
          type: 'ASSET_RETIRED',
          productId: current.productId,
          variantId: current.variantId,
          assetId: id,
          branchId: current.branchId,
          quantityDelta: -1,
          reason: input.reason,
          details: { from: current.operationalStatus, to: 'RETIRED' },
          performedById: principal.userId,
        },
      });
      await this.audit.record(tx, {
        action: 'asset.retired',
        entityType: 'asset',
        entityId: id,
        metadata: { assetTag: current.assetTag, reason: input.reason },
      });
      return this.detail(tx, tenantId, principal, id);
    });
  }

  // --- Internals -------------------------------------------------------------------

  /** Tags are compared without regard to case: "CAM-1" and "cam-1" are one label. */
  async assertTagFree(
    tx: TenantTx,
    tenantId: string,
    assetTag: string,
    exceptId: string | null,
  ): Promise<void> {
    const clash = await tx.asset.count({
      where: {
        tenantId,
        assetTag: { equals: assetTag, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
    });
    if (clash > 0) throw invalid('assetTag', 'Another asset already uses this tag');
  }

  private assertNotRetired(asset: { operationalStatus: string }): void {
    if (asset.operationalStatus === 'RETIRED') {
      throw conflict('This asset is retired and can no longer be changed.');
    }
  }

  /**
   * Loads the asset and locks its row until the transaction ends, so two
   * simultaneous changes (two transfers, a transfer and a retirement) apply
   * one after the other. An asset in a branch the caller cannot see is
   * reported as not found.
   */
  private async lock(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    id: string,
  ): Promise<AssetRow> {
    await tx.$queryRaw`SELECT id FROM assets WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
    const row = await tx.asset.findFirst({
      where: { tenantId, id, ...branchScope(principal) },
      include: infoInclude,
    });
    if (!row) throw notFound('asset');
    return row;
  }

  private async detail(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    id: string,
  ): Promise<AssetDetail> {
    const row = await tx.asset.findFirst({
      where: { tenantId, id, ...branchScope(principal) },
      include: {
        ...infoInclude,
        conditions: { orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }], take: 50 },
        movements: {
          include: movementInclude,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 20,
        },
      },
    });
    if (!row) throw notFound('asset');
    const [definitions, names, movements] = await Promise.all([
      applicableDefinitions(tx, tenantId, row.product.categoryId),
      userNames(
        tx,
        row.conditions.map((entry) => entry.recordedById),
      ),
      toMovements(tx, row.movements),
    ]);
    return {
      ...toInfo(row),
      attributes: readValues(row.attributes),
      attributeDefinitions: definitions.filter((definition) => definition.scope === 'ASSET'),
      purchaseDate: day(row.purchaseDate),
      purchaseCost: money(row.purchaseCost),
      replacementValue: money(row.replacementValue),
      notes: row.notes,
      retiredAt: row.retiredAt ? row.retiredAt.toISOString() : null,
      retirementReason: row.retirementReason,
      conditionHistory: row.conditions.map((entry) => ({
        condition: entry.condition,
        notes: entry.notes,
        recordedBy: entry.recordedById ? (names.get(entry.recordedById) ?? null) : null,
        recordedAt: entry.recordedAt.toISOString(),
      })),
      movements,
    };
  }
}
