import { Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import type { PaginationMeta, ResourceDetail, ResourceInfo } from '@rentflow/types';
import {
  clockToMinutes,
  minutesToClock,
  totalPages,
  type CreateResourceInput,
  type ResourceQuery,
  type ResourceScheduleInput,
  type ResourceStatusInput,
  type UpdateResourceInput,
} from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import {
  applicableDefinitions,
  asJson,
  branchScope,
  checkAttributes,
  invalid,
  notFound,
  readValues,
  requireBranch,
  requireProductOfModel,
  inUse,
} from '../../catalog/application/catalog.support.js';

const infoInclude = {
  product: { select: { id: true, name: true, categoryId: true } },
  branch: { select: { id: true, name: true } },
} as const;

type ResourceRow = Prisma.BookableResourceGetPayload<{ include: typeof infoInclude }>;

const toInfo = (row: ResourceRow): ResourceInfo => ({
  id: row.id,
  code: row.code,
  name: row.name,
  product: { id: row.product.id, name: row.product.name },
  branch: row.branch,
  capacity: row.capacity,
  status: row.status,
});

/**
 * Bookable resources: courts, halls, rooms. A resource is the unit that gets
 * booked, so it carries the category's per-item (ASSET-scope) attributes.
 */
@Injectable()
export class ResourcesService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
  ) {}

  list(
    principal: Principal,
    query: ResourceQuery,
  ): Promise<{ items: ResourceInfo[]; pagination: PaginationMeta }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const where: Prisma.BookableResourceWhereInput = {
        tenantId,
        AND: [branchScope(principal), query.branchId ? { branchId: query.branchId } : {}],
        ...(query.productId ? { productId: query.productId } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.q
          ? {
              OR: [
                { name: { contains: query.q, mode: 'insensitive' } },
                { code: { contains: query.q, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const [total, rows] = await Promise.all([
        tx.bookableResource.count({ where }),
        tx.bookableResource.findMany({
          where,
          include: infoInclude,
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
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

  get(principal: Principal, id: string): Promise<ResourceDetail> {
    return this.tenantDb.run((tx, tenantId) => this.detail(tx, tenantId, principal, id));
  }

  create(principal: Principal, input: CreateResourceInput): Promise<ResourceDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const product = await requireProductOfModel(tx, tenantId, input.productId, 'RESOURCE');
      await requireBranch(tx, tenantId, principal, input.branchId);
      await this.assertCodeFree(tx, tenantId, input.code, null);
      const definitions = await applicableDefinitions(tx, tenantId, product.categoryId);
      const attributes = checkAttributes(definitions, 'ASSET', input.attributes);
      const row = await tx.bookableResource.create({
        data: {
          tenantId,
          productId: input.productId,
          branchId: input.branchId,
          code: input.code,
          name: input.name,
          capacity: input.capacity,
          notes: input.notes,
          attributes: asJson(attributes),
        },
      });
      await this.audit.record(tx, {
        action: 'resource.created',
        entityType: 'resource',
        entityId: row.id,
        metadata: { code: row.code, name: row.name, productId: row.productId },
      });
      return this.detail(tx, tenantId, principal, row.id);
    });
  }

  update(principal: Principal, id: string, input: UpdateResourceInput): Promise<ResourceDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.require(tx, tenantId, principal, id);
      if (input.branchId !== current.branchId) {
        await requireBranch(tx, tenantId, principal, input.branchId);
      }
      if (input.code !== current.code) await this.assertCodeFree(tx, tenantId, input.code, id);
      const definitions = await applicableDefinitions(tx, tenantId, current.product.categoryId);
      const attributes = checkAttributes(definitions, 'ASSET', input.attributes);
      await tx.bookableResource.updateMany({
        where: { tenantId, id },
        data: {
          branchId: input.branchId,
          code: input.code,
          name: input.name,
          capacity: input.capacity,
          notes: input.notes,
          attributes: asJson(attributes),
        },
      });
      await this.audit.record(tx, {
        action: 'resource.updated',
        entityType: 'resource',
        entityId: id,
        metadata: { code: input.code, name: input.name },
      });
      return this.detail(tx, tenantId, principal, id);
    });
  }

  updateStatus(
    principal: Principal,
    id: string,
    input: ResourceStatusInput,
  ): Promise<ResourceDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.require(tx, tenantId, principal, id);
      if (current.status !== input.status) {
        await tx.bookableResource.updateMany({
          where: { tenantId, id },
          data: { status: input.status },
        });
        await this.audit.record(tx, {
          action: 'resource.status_changed',
          entityType: 'resource',
          entityId: id,
          metadata: { from: current.status, to: input.status },
        });
      }
      return this.detail(tx, tenantId, principal, id);
    });
  }

  /** Replaces the weekly schedule. No windows means "follow the business hours". */
  setSchedule(
    principal: Principal,
    id: string,
    input: ResourceScheduleInput,
  ): Promise<ResourceDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      await this.require(tx, tenantId, principal, id);
      await tx.resourceSchedule.deleteMany({ where: { tenantId, resourceId: id } });
      if (input.windows.length > 0) {
        await tx.resourceSchedule.createMany({
          data: input.windows.map((window) => ({
            tenantId,
            resourceId: id,
            dayOfWeek: window.dayOfWeek,
            opensMinute: clockToMinutes(window.opens),
            closesMinute: clockToMinutes(window.closes),
            slotMinutes: window.slotMinutes,
          })),
        });
      }
      await this.audit.record(tx, {
        action: 'resource.schedule_updated',
        entityType: 'resource',
        entityId: id,
        metadata: { windows: input.windows.length },
      });
      return this.detail(tx, tenantId, principal, id);
    });
  }

  /** A resource that has ever been booked or blocked is kept: set it inactive instead. */
  remove(principal: Principal, id: string): Promise<void> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.require(tx, tenantId, principal, id);
      const used = await tx.bookingAllocation.count({ where: { tenantId, resourceId: id } });
      if (used > 0) {
        throw inUse(
          'This resource has bookings or blocked time in its history. Set it to inactive instead of deleting it.',
        );
      }
      await tx.bookableResource.deleteMany({ where: { tenantId, id } });
      await this.audit.record(tx, {
        action: 'resource.deleted',
        entityType: 'resource',
        entityId: id,
        metadata: { code: current.code, name: current.name },
      });
    });
  }

  // --- Internals -------------------------------------------------------------------

  private async assertCodeFree(
    tx: TenantTx,
    tenantId: string,
    code: string,
    exceptId: string | null,
  ): Promise<void> {
    const clash = await tx.bookableResource.count({
      where: { tenantId, code, ...(exceptId ? { id: { not: exceptId } } : {}) },
    });
    if (clash > 0) throw invalid('code', 'Another resource already uses this code');
  }

  private async require(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    id: string,
  ): Promise<ResourceRow> {
    const row = await tx.bookableResource.findFirst({
      where: { tenantId, id, ...branchScope(principal) },
      include: infoInclude,
    });
    if (!row) throw notFound('resource');
    return row;
  }

  private async detail(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    id: string,
  ): Promise<ResourceDetail> {
    const row = await tx.bookableResource.findFirst({
      where: { tenantId, id, ...branchScope(principal) },
      include: {
        ...infoInclude,
        schedules: { orderBy: [{ dayOfWeek: 'asc' }, { opensMinute: 'asc' }] },
      },
    });
    if (!row) throw notFound('resource');
    const definitions = await applicableDefinitions(tx, tenantId, row.product.categoryId);
    return {
      ...toInfo(row),
      attributes: readValues(row.attributes),
      attributeDefinitions: definitions.filter((definition) => definition.scope === 'ASSET'),
      notes: row.notes,
      schedule: row.schedules.map((window) => ({
        dayOfWeek: window.dayOfWeek,
        opens: minutesToClock(window.opensMinute),
        closes: minutesToClock(window.closesMinute),
        slotMinutes: window.slotMinutes,
      })),
    };
  }
}
