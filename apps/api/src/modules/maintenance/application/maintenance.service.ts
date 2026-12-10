import { Injectable } from '@nestjs/common';
import {
  Prisma,
  expireBookingHolds,
  localDay,
  nextTenantNumber,
  spokenInstant,
} from '@rentflow/database';
import {
  MaintenanceErrorCodes,
  type MaintenanceCostInfo,
  type MaintenanceOverview,
  type MaintenanceRequestInfo,
  type PaginationMeta,
  type UnitMaintenanceHistory,
  type WorkOrderDetail,
  type WorkOrderSummary,
} from '@rentflow/types';
import {
  totalPages,
  type MaintenanceCostInput,
  type MaintenanceRequestCloseInput,
  type MaintenanceRequestInput,
  type MaintenanceRequestQuery,
  type UnitHistoryQuery,
  type WorkOrderCancelInput,
  type WorkOrderCompleteInput,
  type WorkOrderInput,
  type WorkOrderQuery,
  type WorkOrderUpdateInput,
} from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { isUniqueViolation } from '../../auth/infrastructure/identity.repository.js';
import { assertNotBooked } from '../../bookings/application/allocation.js';
import { placeOf } from '../../bookings/application/bookings.support.js';
import {
  branchScope,
  canUseBranch,
  conflict,
  invalid,
  notFound,
} from '../../catalog/application/catalog.support.js';
import { customerName } from '../../customers/application/customers.service.js';
import { userNames } from '../../inventory/application/inventory.support.js';
import { Notifier } from '../../notifications/application/notifier.service.js';
import {
  assertWindowFree,
  lockUnit,
  maintenancePerson,
  orderInclude,
  requestInclude,
  resolveUnit,
  sumCosts,
  targetOf,
  toOrderSummary,
  toRequest,
  toUnit,
  unitInclude,
  wrongStatus,
  type OrderRow,
  type UnitTarget,
} from './maintenance.support.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const PRIORITY_WORDS = { LOW: 'low', NORMAL: 'normal', HIGH: 'high', URGENT: 'urgent' } as const;

/**
 * Maintenance requests and work orders.
 *
 * A unit under maintenance cannot be allocated, by two separate facts. The
 * planned time of out-of-service work is held by a block, which the booking
 * engine and the database's exclusion constraint both respect. And from the
 * moment work starts the unit's own status says so, which is what allocation
 * and check-out look at.
 */
@Injectable()
export class MaintenanceService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly notifier: Notifier,
  ) {}

  // --- Requests --------------------------------------------------------------------

  listRequests(
    principal: Principal,
    query: MaintenanceRequestQuery,
  ): Promise<{ items: MaintenanceRequestInfo[]; pagination: PaginationMeta }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const where: Prisma.MaintenanceRequestWhereInput = {
        tenantId,
        AND: [branchScope(principal), query.branchId ? { branchId: query.branchId } : {}],
        ...(query.status ? { status: query.status } : {}),
        ...(query.assetId ? { assetId: query.assetId } : {}),
        ...(query.resourceId ? { resourceId: query.resourceId } : {}),
        ...(query.q
          ? {
              OR: [
                { title: { contains: query.q, mode: 'insensitive' } },
                { number: { contains: query.q, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const [rows, total] = await Promise.all([
        tx.maintenanceRequest.findMany({
          where,
          include: requestInclude,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        tx.maintenanceRequest.count({ where }),
      ]);
      const names = await userNames(
        tx,
        rows.flatMap((row) => [row.reportedById, row.closedById]),
      );
      return {
        items: rows.map((row) => toRequest(row, names)),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: totalPages(total, query.pageSize),
        },
      };
    });
  }

  getRequest(principal: Principal, id: string): Promise<MaintenanceRequestInfo> {
    return this.tenantDb.run((tx, tenantId) => this.requestInfo(tx, tenantId, principal, id));
  }

  createRequest(
    principal: Principal,
    input: MaintenanceRequestInput,
  ): Promise<MaintenanceRequestInfo> {
    return this.tenantDb
      .run(async (tx, tenantId) => {
        let unit: { assetId?: string; resourceId?: string } = {
          ...(input.assetId ? { assetId: input.assetId } : {}),
          ...(input.resourceId ? { resourceId: input.resourceId } : {}),
        };
        if (input.damageReportId) {
          const damage = await tx.damageReport.findFirst({
            where: { tenantId, id: input.damageReportId },
            select: { assetId: true },
          });
          if (!damage) throw invalid('damageReportId', 'That damage report was not found');
          if (!damage.assetId) {
            throw invalid(
              'damageReportId',
              'That damage report is not about a tracked asset, so there is nothing to repair',
            );
          }
          unit = { assetId: damage.assetId };
        }
        const resolved = await resolveUnit(tx, tenantId, principal, unit);
        const number = await nextTenantNumber(tx, tenantId, 'maintenance_request', 'MR');
        const row = await tx.maintenanceRequest.create({
          data: {
            tenantId,
            number,
            branchId: resolved.branchId,
            ...resolved.target,
            source: input.damageReportId ? 'DAMAGE_REPORT' : 'MANUAL',
            damageReportId: input.damageReportId ?? null,
            title: input.title,
            description: input.description,
            priority: input.priority,
            reportedById: principal.userId,
          },
          select: { id: true },
        });
        await this.audit.record(tx, {
          action: 'maintenance.request_created',
          entityType: 'maintenance_request',
          entityId: row.id,
          metadata: { number, unit: resolved.label, priority: input.priority },
        });
        return this.requestInfo(tx, tenantId, principal, row.id);
      })
      .catch((error: unknown) => {
        if (isUniqueViolation(error)) {
          throw conflict('There is already a maintenance request for this damage report.');
        }
        throw error;
      });
  }

  /** Closes a request without (further) work: it was dealt with, or is not going to be. */
  closeRequest(
    principal: Principal,
    id: string,
    input: MaintenanceRequestCloseInput,
    now = new Date(),
  ): Promise<MaintenanceRequestInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.requestInfo(tx, tenantId, principal, id);
      if (current.status === 'RESOLVED' || current.status === 'REJECTED') {
        throw wrongStatus('This request is already closed.');
      }
      if (current.workOrders.some((order) => ['SCHEDULED', 'IN_PROGRESS'].includes(order.status))) {
        throw wrongStatus(
          'A work order for this request is still open. Complete or cancel it first.',
        );
      }
      await tx.maintenanceRequest.updateMany({
        where: { tenantId, id },
        data: {
          status: input.outcome,
          resolution: input.resolution,
          closedById: principal.userId,
          closedAt: now,
        },
      });
      if (input.outcome === 'RESOLVED' && current.damageReportId) {
        await tx.damageReport.updateMany({
          where: { tenantId, id: current.damageReportId },
          data: { status: 'RESOLVED' },
        });
      }
      await this.audit.record(tx, {
        action: 'maintenance.request_closed',
        entityType: 'maintenance_request',
        entityId: id,
        metadata: { number: current.number, outcome: input.outcome },
      });
      return this.requestInfo(tx, tenantId, principal, id);
    });
  }

  // --- Work orders: reading ----------------------------------------------------------

  listWorkOrders(
    principal: Principal,
    query: WorkOrderQuery,
  ): Promise<{ items: WorkOrderSummary[]; pagination: PaginationMeta }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const where: Prisma.MaintenanceWorkOrderWhereInput = {
        tenantId,
        AND: [branchScope(principal), query.branchId ? { branchId: query.branchId } : {}],
        ...(query.status
          ? { status: query.status }
          : query.open
            ? { status: { in: ['SCHEDULED', 'IN_PROGRESS'] } }
            : {}),
        ...(query.type ? { type: query.type } : {}),
        ...(query.assetId ? { assetId: query.assetId } : {}),
        ...(query.resourceId ? { resourceId: query.resourceId } : {}),
        ...(query.mine ? { assignedToId: principal.userId } : {}),
        ...(query.q
          ? {
              OR: [
                { title: { contains: query.q, mode: 'insensitive' } },
                { number: { contains: query.q, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const [rows, total] = await Promise.all([
        tx.maintenanceWorkOrder.findMany({
          where,
          include: orderInclude,
          // Open work first by when it is planned; history newest first.
          orderBy:
            query.open || query.status === 'SCHEDULED' || query.status === 'IN_PROGRESS'
              ? [{ plannedStart: 'asc' }, { id: 'asc' }]
              : [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        tx.maintenanceWorkOrder.count({ where }),
      ]);
      return {
        items: await this.summaries(tx, tenantId, rows),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: totalPages(total, query.pageSize),
        },
      };
    });
  }

  getWorkOrder(principal: Principal, id: string): Promise<WorkOrderDetail> {
    return this.tenantDb.run((tx, tenantId) => this.orderDetail(tx, tenantId, principal, id));
  }

  overview(principal: Principal, now = new Date()): Promise<MaintenanceOverview> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const scope = branchScope(principal);
      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { currency: true, timezone: true },
      });
      const monthStart = localDay(now, tenant?.timezone ?? 'Asia/Manila');
      monthStart.setUTCDate(1);
      const [openRequests, scheduled, inProgress, overdue, assetsOut, resourcesOut, costs] =
        await Promise.all([
          tx.maintenanceRequest.count({
            where: { tenantId, ...scope, status: { in: ['OPEN', 'IN_PROGRESS'] } },
          }),
          tx.maintenanceWorkOrder.count({ where: { tenantId, ...scope, status: 'SCHEDULED' } }),
          tx.maintenanceWorkOrder.count({ where: { tenantId, ...scope, status: 'IN_PROGRESS' } }),
          tx.maintenanceWorkOrder.count({
            where: {
              tenantId,
              ...scope,
              status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
              plannedEnd: { lt: now },
            },
          }),
          tx.asset.count({
            where: { tenantId, ...scope, operationalStatus: { in: ['MAINTENANCE', 'DAMAGED'] } },
          }),
          tx.bookableResource.count({ where: { tenantId, ...scope, status: 'MAINTENANCE' } }),
          tx.maintenanceCost.aggregate({
            where: {
              tenantId,
              workOrder: { ...scope, status: 'COMPLETED', completedAt: { gte: monthStart } },
            },
            _sum: { amount: true },
          }),
        ]);
      return {
        openRequests,
        scheduled,
        inProgress,
        overdue,
        unitsOutOfService: assetsOut + resourcesOut,
        costThisMonth: (costs._sum.amount ?? new Prisma.Decimal(0)).toFixed(2),
        currency: tenant?.currency ?? 'PHP',
      };
    });
  }

  /** Everything that was done to one unit. */
  history(principal: Principal, query: UnitHistoryQuery): Promise<UnitMaintenanceHistory> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const unit = await resolveUnit(tx, tenantId, principal, query);
      const rows = await tx.maintenanceWorkOrder.findMany({
        where: { tenantId, ...unit.target },
        include: orderInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 200,
      });
      const workOrders = await this.summaries(tx, tenantId, rows);
      const total = rows.reduce(
        (sum, row) => (row.status === 'CANCELLED' ? sum : sum.add(sumCosts(row.costs))),
        new Prisma.Decimal(0),
      );
      const first = rows[0];
      const loaded = first ? toUnit(first) : await this.loadUnit(tx, tenantId, unit.target);
      return {
        unit: loaded,
        workOrders,
        totalCost: total.toFixed(2),
        totalDowntimeMinutes: rows.reduce((sum, row) => sum + (downtimeMinutes(row) ?? 0), 0),
        currency: workOrders[0]?.currency ?? (await placeOf(tx, tenantId, unit.branchId)).currency,
      };
    });
  }

  // --- Work orders: changing -----------------------------------------------------------

  createWorkOrder(
    principal: Principal,
    input: WorkOrderInput,
    now = new Date(),
  ): Promise<WorkOrderDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      let unitInput: { assetId?: string | undefined; resourceId?: string | undefined } = {
        assetId: input.assetId,
        resourceId: input.resourceId,
      };
      if (input.requestId) {
        const request = await tx.maintenanceRequest.findFirst({
          where: { tenantId, id: input.requestId, ...branchScope(principal) },
          select: { status: true, assetId: true, resourceId: true },
        });
        if (!request) throw invalid('requestId', 'That request was not found');
        if (request.status === 'RESOLVED' || request.status === 'REJECTED') {
          throw invalid('requestId', 'That request is closed');
        }
        unitInput = {
          assetId: request.assetId ?? undefined,
          resourceId: request.resourceId ?? undefined,
        };
      }
      const unit = await resolveUnit(tx, tenantId, principal, unitInput);
      if (['RETIRED', 'LOST', 'INACTIVE'].includes(unit.status)) {
        throw invalid(
          'assetId' in unit.target ? 'assetId' : 'resourceId',
          `${unit.label} is ${unit.status.toLowerCase()}, so no work can be planned for it`,
        );
      }
      await this.assertAssignee(tx, tenantId, input.assignedToId);

      const plannedStart = new Date(input.plannedStart);
      const plannedEnd = new Date(input.plannedEnd);
      const blockId = input.outOfService
        ? await this.reserve(tx, tenantId, principal, unit.target, {
            startsAt: plannedStart,
            endsAt: plannedEnd,
            title: input.title,
            now,
          })
        : null;

      const number = await nextTenantNumber(tx, tenantId, 'work_order', 'WO');
      const row = await tx.maintenanceWorkOrder.create({
        data: {
          tenantId,
          number,
          branchId: unit.branchId,
          ...unit.target,
          requestId: input.requestId ?? null,
          type: input.type,
          priority: input.priority,
          title: input.title,
          instructions: input.instructions,
          outOfService: input.outOfService,
          assignedToId: input.assignedToId,
          plannedStart,
          plannedEnd,
          blockId,
          createdById: principal.userId,
        },
        select: { id: true },
      });
      if (input.requestId) {
        await tx.maintenanceRequest.updateMany({
          where: { tenantId, id: input.requestId, status: 'OPEN' },
          data: { status: 'IN_PROGRESS' },
        });
      }
      await this.audit.record(tx, {
        action: 'maintenance.work_order_created',
        entityType: 'maintenance_work_order',
        entityId: row.id,
        metadata: { number, unit: unit.label, type: input.type, outOfService: input.outOfService },
      });
      // Nobody needs telling about work they gave themselves.
      if (input.assignedToId && input.assignedToId !== principal.userId) {
        await this.notifyAssigned(tx, tenantId, row.id, input.assignedToId);
      }
      return this.orderDetail(tx, tenantId, principal, row.id);
    });
  }

  /** Changes a work order that has not started. Moving it moves its block. */
  updateWorkOrder(
    principal: Principal,
    id: string,
    input: WorkOrderUpdateInput,
    now = new Date(),
  ): Promise<WorkOrderDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.lockOrder(tx, tenantId, principal, id);
      if (current.status !== 'SCHEDULED') {
        throw wrongStatus('Only a work order that has not started can be changed.');
      }
      if (input.assignedToId) await this.assertAssignee(tx, tenantId, input.assignedToId);

      let blockId = current.blockId;
      const moved = input.plannedStart !== undefined && input.plannedEnd !== undefined;
      const plannedStart = moved ? new Date(input.plannedStart as string) : current.plannedStart;
      const plannedEnd = moved ? new Date(input.plannedEnd as string) : current.plannedEnd;
      if (current.outOfService && (moved || blockId === null)) {
        // Also the way to reserve an order whose time was taken when it was raised.
        blockId = await this.reserve(tx, tenantId, principal, targetOf(current), {
          startsAt: plannedStart,
          endsAt: plannedEnd,
          title: input.title ?? current.title,
          now,
          existingBlockId: blockId,
        });
      }
      await tx.maintenanceWorkOrder.updateMany({
        where: { tenantId, id },
        data: {
          ...(input.type !== undefined ? { type: input.type } : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.instructions !== undefined ? { instructions: input.instructions } : {}),
          ...(input.assignedToId !== undefined ? { assignedToId: input.assignedToId } : {}),
          plannedStart,
          plannedEnd,
          blockId,
        },
      });
      await this.audit.record(tx, {
        action: 'maintenance.work_order_updated',
        entityType: 'maintenance_work_order',
        entityId: id,
        metadata: { number: current.number, moved },
      });
      if (
        input.assignedToId &&
        input.assignedToId !== current.assignedToId &&
        input.assignedToId !== principal.userId
      ) {
        await this.notifyAssigned(tx, tenantId, id, input.assignedToId);
      }
      return this.orderDetail(tx, tenantId, principal, id);
    });
  }

  /** Work begins. A unit taken out of service is marked so, from now. */
  startWorkOrder(principal: Principal, id: string, now = new Date()): Promise<WorkOrderDetail> {
    return this.tenantDb
      .run(async (tx, tenantId) => {
        const current = await this.lockOrder(tx, tenantId, principal, id);
        if (current.status !== 'SCHEDULED') {
          throw wrongStatus('This work order has already been started or closed.');
        }
        const target = targetOf(current);
        let statusBefore: string | null = null;
        let blockId = current.blockId;

        if (current.outOfService) {
          await lockUnit(tx, tenantId, target);
          if ('assetId' in target) {
            const out = await tx.rentalItem.findFirst({
              where: { tenantId, assetId: target.assetId, rental: { status: 'ACTIVE' } },
              select: { rental: { select: { booking: { select: { reference: true } } } } },
            });
            if (out) {
              throw new AppException(
                409,
                MaintenanceErrorCodes.UNIT_BUSY,
                `The unit is out on rental ${out.rental.booking.reference}. Work can start when it is back.`,
              );
            }
          }
          // From now until the planned end, or an hour if that has passed.
          const until = new Date(Math.max(current.plannedEnd.getTime(), now.getTime() + HOUR_MS));
          blockId = await this.reserve(tx, tenantId, principal, target, {
            startsAt: now,
            endsAt: until,
            title: current.title,
            now,
            existingBlockId: blockId,
          });
          statusBefore = await this.setUnitStatus(tx, tenantId, principal, target, 'MAINTENANCE', {
            reason: `Work order ${current.number} started`,
          });
        }
        await tx.maintenanceWorkOrder.updateMany({
          where: { tenantId, id },
          data: { status: 'IN_PROGRESS', startedAt: now, statusBefore, blockId },
        });
        await this.audit.record(tx, {
          action: 'maintenance.work_order_started',
          entityType: 'maintenance_work_order',
          entityId: id,
          metadata: { number: current.number },
        });
        return this.orderDetail(tx, tenantId, principal, id);
      })
      .catch((error: unknown) => {
        if (isUniqueViolation(error)) {
          throw new AppException(
            409,
            MaintenanceErrorCodes.UNIT_BUSY,
            'Other work is already keeping this unit out of service. Complete it first.',
          );
        }
        throw error;
      });
  }

  completeWorkOrder(
    principal: Principal,
    id: string,
    input: WorkOrderCompleteInput,
    now = new Date(),
  ): Promise<WorkOrderDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.lockOrder(tx, tenantId, principal, id);
      if (current.status !== 'IN_PROGRESS') {
        throw wrongStatus(
          current.status === 'SCHEDULED'
            ? 'Start the work order before completing it.'
            : 'This work order is already closed.',
        );
      }
      const target = targetOf(current);
      const isAsset = 'assetId' in target;
      if (input.outcome === 'RETIRED' && !isAsset) {
        throw invalid('outcome', 'Only an asset can be retired');
      }
      if (input.conditionAfter && !isAsset) {
        throw invalid('conditionAfter', 'Condition is recorded for assets only');
      }
      await lockUnit(tx, tenantId, target);
      // The time kept for the work goes back to booking from now.
      await this.releaseBlock(tx, tenantId, current.blockId, now);

      const reason = `Work order ${current.number} completed`;
      if (input.outcome === 'RETURNED_TO_SERVICE') {
        // Work that never took the unit out of service leaves its status alone.
        if (current.outOfService) {
          await this.setUnitStatus(
            tx,
            tenantId,
            principal,
            target,
            isAsset ? 'AVAILABLE' : 'ACTIVE',
            {
              reason,
            },
          );
        }
      } else if (input.outcome === 'STILL_OUT_OF_SERVICE') {
        await this.setUnitStatus(tx, tenantId, principal, target, 'MAINTENANCE', { reason });
      } else if (isAsset) {
        await assertNotBooked(tx, tenantId, target, 'retire it', now);
        const asset = await tx.asset.findFirstOrThrow({
          where: { tenantId, id: target.assetId },
          select: { productId: true, variantId: true, branchId: true, operationalStatus: true },
        });
        await tx.asset.updateMany({
          where: { tenantId, id: target.assetId },
          data: {
            operationalStatus: 'RETIRED',
            retiredAt: now,
            retirementReason: `${current.number}: ${input.workDone}`.slice(0, 500),
          },
        });
        await tx.inventoryMovement.create({
          data: {
            tenantId,
            type: 'ASSET_RETIRED',
            productId: asset.productId,
            variantId: asset.variantId,
            assetId: target.assetId,
            branchId: asset.branchId,
            quantityDelta: -1,
            reason,
            details: { from: asset.operationalStatus, to: 'RETIRED' },
            performedById: principal.userId,
          },
        });
        // Nothing more is planned for a unit that is gone.
        await tx.maintenanceSchedule.updateMany({
          where: { tenantId, assetId: target.assetId, active: true },
          data: { active: false },
        });
      }
      if (isAsset && input.conditionAfter && input.outcome !== 'RETIRED') {
        await tx.asset.updateMany({
          where: { tenantId, id: target.assetId },
          data: { condition: input.conditionAfter },
        });
        await tx.assetConditionLog.create({
          data: {
            tenantId,
            assetId: target.assetId,
            condition: input.conditionAfter,
            notes: reason,
            recordedById: principal.userId,
            recordedAt: now,
          },
        });
      }

      await tx.maintenanceWorkOrder.updateMany({
        where: { tenantId, id },
        data: {
          status: 'COMPLETED',
          completedAt: now,
          completedById: principal.userId,
          outcome: input.outcome,
          workDone: input.workDone,
          conditionAfter: input.conditionAfter ?? null,
          blockId: null,
        },
      });

      if (current.requestId) {
        await this.settleRequest(tx, tenantId, current.requestId, {
          resolved: input.outcome !== 'STILL_OUT_OF_SERVICE',
          resolution: input.workDone,
          userId: principal.userId,
          now,
        });
      }
      if (current.scheduleId) {
        const place = await placeOf(tx, tenantId, current.branchId);
        const doneOn = localDay(now, place.timezone);
        const schedule = await tx.maintenanceSchedule.findFirst({
          where: { tenantId, id: current.scheduleId },
          select: { intervalDays: true },
        });
        if (schedule) {
          await tx.maintenanceSchedule.updateMany({
            where: { tenantId, id: current.scheduleId },
            data: {
              lastDoneOn: doneOn,
              nextDueOn: new Date(doneOn.getTime() + schedule.intervalDays * DAY_MS),
            },
          });
        }
      }
      await this.audit.record(tx, {
        action: 'maintenance.work_order_completed',
        entityType: 'maintenance_work_order',
        entityId: id,
        metadata: { number: current.number, outcome: input.outcome },
      });
      return this.orderDetail(tx, tenantId, principal, id);
    });
  }

  cancelWorkOrder(
    principal: Principal,
    id: string,
    input: WorkOrderCancelInput,
    now = new Date(),
  ): Promise<WorkOrderDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.lockOrder(tx, tenantId, principal, id);
      if (current.status !== 'SCHEDULED' && current.status !== 'IN_PROGRESS') {
        throw wrongStatus('This work order is already closed.');
      }
      const target = targetOf(current);
      await lockUnit(tx, tenantId, target);
      await this.releaseBlock(tx, tenantId, current.blockId, now);
      if (current.status === 'IN_PROGRESS' && current.outOfService && current.statusBefore) {
        // Put the unit back as it was found, unless someone changed it meanwhile.
        await this.setUnitStatus(tx, tenantId, principal, target, current.statusBefore, {
          reason: `Work order ${current.number} cancelled`,
          onlyFrom: 'MAINTENANCE',
        });
      }
      await tx.maintenanceWorkOrder.updateMany({
        where: { tenantId, id },
        data: { status: 'CANCELLED', cancelReason: input.reason, blockId: null },
      });
      if (current.requestId) {
        await this.settleRequest(tx, tenantId, current.requestId, {
          resolved: false,
          resolution: '',
          userId: principal.userId,
          now,
        });
      }
      if (current.scheduleId) {
        // Skipped, not postponed: the schedule moves on to its next round.
        const schedule = await tx.maintenanceSchedule.findFirst({
          where: { tenantId, id: current.scheduleId },
          select: { intervalDays: true, nextDueOn: true },
        });
        if (schedule) {
          await tx.maintenanceSchedule.updateMany({
            where: { tenantId, id: current.scheduleId },
            data: {
              nextDueOn: new Date(schedule.nextDueOn.getTime() + schedule.intervalDays * DAY_MS),
            },
          });
        }
      }
      await this.audit.record(tx, {
        action: 'maintenance.work_order_cancelled',
        entityType: 'maintenance_work_order',
        entityId: id,
        metadata: { number: current.number, reason: input.reason },
      });
      return this.orderDetail(tx, tenantId, principal, id);
    });
  }

  // --- Costs ---------------------------------------------------------------------------

  addCost(principal: Principal, id: string, input: MaintenanceCostInput): Promise<WorkOrderDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.lockOrder(tx, tenantId, principal, id);
      if (current.status === 'CANCELLED') {
        throw wrongStatus('A cancelled work order has no costs.');
      }
      const cost = await tx.maintenanceCost.create({
        data: {
          tenantId,
          workOrderId: id,
          type: input.type,
          description: input.description,
          amount: new Prisma.Decimal(input.amount),
          createdById: principal.userId,
        },
        select: { id: true },
      });
      await this.audit.record(tx, {
        action: 'maintenance.cost_added',
        entityType: 'maintenance_work_order',
        entityId: id,
        metadata: {
          number: current.number,
          costId: cost.id,
          type: input.type,
          amount: input.amount,
        },
      });
      return this.orderDetail(tx, tenantId, principal, id);
    });
  }

  removeCost(principal: Principal, id: string, costId: string): Promise<WorkOrderDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.lockOrder(tx, tenantId, principal, id);
      const cost = await tx.maintenanceCost.findFirst({
        where: { tenantId, id: costId, workOrderId: id },
        select: { amount: true, type: true, description: true },
      });
      if (!cost) throw notFound('cost');
      await tx.maintenanceCost.deleteMany({ where: { tenantId, id: costId } });
      // The entry is gone from the work order; what it was stays in the audit log.
      await this.audit.record(tx, {
        action: 'maintenance.cost_removed',
        entityType: 'maintenance_work_order',
        entityId: id,
        metadata: {
          number: current.number,
          type: cost.type,
          description: cost.description,
          amount: cost.amount.toFixed(2),
        },
      });
      return this.orderDetail(tx, tenantId, principal, id);
    });
  }

  // --- Internals -------------------------------------------------------------------------

  /** The work order, locked, if this person reaches its branch. */
  async lockOrder(tx: TenantTx, tenantId: string, principal: Principal, id: string) {
    await tx.$queryRaw`
      SELECT id FROM maintenance_work_orders
       WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
    const row = await tx.maintenanceWorkOrder.findFirst({ where: { tenantId, id } });
    if (!row || !canUseBranch(principal, row.branchId)) throw notFound('work order');
    return row;
  }

  /**
   * Keeps a window out of booking for a unit, or moves the block that already
   * does. Refuses when a booking is in the way.
   */
  private async reserve(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    target: UnitTarget,
    window: {
      startsAt: Date;
      endsAt: Date;
      title: string;
      now: Date;
      existingBlockId?: string | null;
    },
  ): Promise<string> {
    await lockUnit(tx, tenantId, target);
    // A hold that has run out is not a booking in the way.
    await expireBookingHolds(tx, window.now, tenantId);
    const existing = window.existingBlockId ?? null;
    await assertWindowFree(tx, tenantId, target, window.startsAt, window.endsAt, existing);
    if (existing) {
      const moved = await tx.bookingAllocation.updateMany({
        where: { tenantId, id: existing, kind: 'BLOCK', active: true },
        data: { startsAt: window.startsAt, endsAt: window.endsAt },
      });
      if (moved.count > 0) return existing;
    }
    const block = await tx.bookingAllocation.create({
      data: {
        tenantId,
        kind: 'BLOCK',
        ...target,
        startsAt: window.startsAt,
        endsAt: window.endsAt,
        reason: `Maintenance: ${window.title}`,
        createdById: principal.userId,
      },
      select: { id: true },
    });
    return block.id;
  }

  private async releaseBlock(
    tx: TenantTx,
    tenantId: string,
    blockId: string | null,
    now: Date,
  ): Promise<void> {
    if (!blockId) return;
    await tx.bookingAllocation.updateMany({
      where: { tenantId, id: blockId, kind: 'BLOCK', active: true },
      data: { active: false, releasedAt: now },
    });
  }

  /**
   * Changes whether a unit can be put to work, and records it the way a
   * change made by hand is recorded. Returns the status it had.
   */
  private async setUnitStatus(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    target: UnitTarget,
    status: string,
    options: { reason: string; onlyFrom?: string },
  ): Promise<string> {
    if ('assetId' in target) {
      const asset = await tx.asset.findFirstOrThrow({
        where: { tenantId, id: target.assetId },
        select: { operationalStatus: true, productId: true, variantId: true, branchId: true },
      });
      const from = asset.operationalStatus;
      const to = status as typeof from;
      // A retired or lost asset is never brought back by a work order.
      if (from === to || from === 'RETIRED' || from === 'LOST') return from;
      if (options.onlyFrom && from !== options.onlyFrom) return from;
      await tx.asset.updateMany({
        where: { tenantId, id: target.assetId },
        data: { operationalStatus: to },
      });
      await tx.inventoryMovement.create({
        data: {
          tenantId,
          type: 'ASSET_STATUS_CHANGED',
          productId: asset.productId,
          variantId: asset.variantId,
          assetId: target.assetId,
          branchId: asset.branchId,
          reason: options.reason,
          details: { from, to },
          performedById: principal.userId,
        },
      });
      return from;
    }
    const resource = await tx.bookableResource.findFirstOrThrow({
      where: { tenantId, id: target.resourceId },
      select: { status: true },
    });
    const from = resource.status;
    const to = status as typeof from;
    if (from === to || from === 'INACTIVE') return from;
    if (options.onlyFrom && from !== options.onlyFrom) return from;
    await tx.bookableResource.updateMany({
      where: { tenantId, id: target.resourceId },
      data: { status: to },
    });
    await this.audit.record(tx, {
      action: 'resource.status_changed',
      entityType: 'bookable_resource',
      entityId: target.resourceId,
      metadata: { from, to, reason: options.reason },
    });
    return from;
  }

  /** After a work order closes: the request it answered is resolved, or open again. */
  private async settleRequest(
    tx: TenantTx,
    tenantId: string,
    requestId: string,
    result: { resolved: boolean; resolution: string; userId: string; now: Date },
  ): Promise<void> {
    const open = await tx.maintenanceWorkOrder.count({
      where: { tenantId, requestId, status: { in: ['SCHEDULED', 'IN_PROGRESS'] } },
    });
    if (open > 0) return;
    const request = await tx.maintenanceRequest.findFirst({
      where: { tenantId, id: requestId, status: { in: ['OPEN', 'IN_PROGRESS'] } },
      select: { damageReportId: true },
    });
    if (!request) return;
    if (!result.resolved) {
      await tx.maintenanceRequest.updateMany({
        where: { tenantId, id: requestId },
        data: { status: 'OPEN' },
      });
      return;
    }
    await tx.maintenanceRequest.updateMany({
      where: { tenantId, id: requestId },
      data: {
        status: 'RESOLVED',
        resolution: result.resolution.slice(0, 1000),
        closedById: result.userId,
        closedAt: result.now,
      },
    });
    if (request.damageReportId) {
      await tx.damageReport.updateMany({
        where: { tenantId, id: request.damageReportId },
        data: { status: 'RESOLVED' },
      });
    }
  }

  /** Work is assigned only to someone who works here. */
  private async assertAssignee(
    tx: TenantTx,
    tenantId: string,
    userId: string | null,
  ): Promise<void> {
    if (!userId) return;
    const member = await tx.tenantMembership.count({
      where: { tenantId, userId, status: 'ACTIVE' },
    });
    if (member === 0) throw invalid('assignedToId', 'Choose an active member of the team');
  }

  private async notifyAssigned(
    tx: TenantTx,
    tenantId: string,
    id: string,
    userId: string,
  ): Promise<void> {
    const order = await tx.maintenanceWorkOrder.findFirst({
      where: { tenantId, id },
      include: orderInclude,
    });
    if (!order) return;
    const place = await placeOf(tx, tenantId, order.branchId);
    await this.notifier.raise(tx, {
      tenantId,
      event: 'maintenance.assigned',
      to: { userIds: [userId] },
      entityType: 'maintenance_work_order',
      entityId: id,
      link: `/app/maintenance/work-orders/${id}`,
      variables: {
        number: order.number,
        title: order.title,
        unit: toUnit(order).label,
        plannedStart: spokenInstant(order.plannedStart, place.timezone),
        priority: PRIORITY_WORDS[order.priority],
      },
    });
  }

  private async loadUnit(tx: TenantTx, tenantId: string, target: UnitTarget) {
    if ('assetId' in target) {
      const asset = await tx.asset.findFirstOrThrow({
        where: { tenantId, id: target.assetId },
        select: unitInclude.asset.select,
      });
      return toUnit({ asset, resource: null });
    }
    const resource = await tx.bookableResource.findFirstOrThrow({
      where: { tenantId, id: target.resourceId },
      select: unitInclude.resource.select,
    });
    return toUnit({ asset: null, resource });
  }

  private async summaries(
    tx: TenantTx,
    tenantId: string,
    rows: readonly OrderRow[],
  ): Promise<WorkOrderSummary[]> {
    const [names, tenant] = await Promise.all([
      userNames(
        tx,
        rows.map((row) => row.assignedToId),
      ),
      tx.tenant.findUnique({
        where: { id: tenantId },
        select: { timezone: true, currency: true },
      }),
    ]);
    const place = {
      timezone: tenant?.timezone ?? 'Asia/Manila',
      currency: tenant?.currency ?? 'PHP',
    };
    return rows.map((row) => toOrderSummary(row, names, place));
  }

  private async requestInfo(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    id: string,
  ): Promise<MaintenanceRequestInfo> {
    const row = await tx.maintenanceRequest.findFirst({
      where: { tenantId, id, ...branchScope(principal) },
      include: requestInclude,
    });
    if (!row) throw notFound('maintenance request');
    return toRequest(row, await userNames(tx, [row.reportedById, row.closedById]));
  }

  async orderDetail(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    id: string,
    now = new Date(),
  ): Promise<WorkOrderDetail> {
    const row = await tx.maintenanceWorkOrder.findFirst({
      where: { tenantId, id, ...branchScope(principal) },
      include: {
        ...unitInclude,
        branch: { select: { id: true, name: true, timezone: true } },
        costs: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
        photos: {
          where: { document: { status: 'READY' } },
          include: {
            document: { select: { fileName: true, mimeType: true, sizeBytes: true } },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
        request: { select: { id: true, number: true, title: true } },
        schedule: { select: { id: true, title: true } },
      },
    });
    if (!row) throw notFound('work order');
    const names = await userNames(tx, [
      row.assignedToId,
      row.createdById,
      row.completedById,
      ...row.costs.map((cost) => cost.createdById),
    ]);
    const place = await placeOf(tx, tenantId, row.branchId);
    const open = row.status === 'SCHEDULED' || row.status === 'IN_PROGRESS';
    const upcoming = open
      ? await tx.bookingAllocation.findMany({
          where: {
            tenantId,
            active: true,
            kind: { not: 'BLOCK' },
            ...targetOf(row),
            endsAt: { gt: now },
            // The next thirty days, and always the whole of the planned time.
            startsAt: {
              lt: new Date(Math.max(now.getTime() + 30 * DAY_MS, row.plannedEnd.getTime())),
            },
          },
          select: {
            startsAt: true,
            endsAt: true,
            item: {
              select: {
                booking: {
                  select: {
                    id: true,
                    reference: true,
                    customer: {
                      select: { firstName: true, lastName: true, companyName: true, type: true },
                    },
                  },
                },
              },
            },
          },
          orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
          take: 10,
        })
      : [];
    const costs: MaintenanceCostInfo[] = row.costs.map((cost) => ({
      id: cost.id,
      type: cost.type,
      description: cost.description,
      amount: cost.amount.toFixed(2),
      createdBy: maintenancePerson(cost.createdById, names),
      createdAt: cost.createdAt.toISOString(),
    }));
    return {
      ...toOrderSummary(row, names, place),
      instructions: row.instructions,
      workDone: row.workDone,
      cancelReason: row.cancelReason,
      conditionAfter: row.conditionAfter,
      request: row.request,
      schedule: row.schedule,
      createdBy: maintenancePerson(row.createdById, names),
      completedBy: maintenancePerson(row.completedById, names),
      costs,
      photos: row.photos.map((photo) => ({
        id: photo.id,
        stage: photo.stage,
        fileName: photo.document.fileName,
        mimeType: photo.document.mimeType,
        sizeBytes: photo.document.sizeBytes,
        createdAt: photo.createdAt.toISOString(),
      })),
      downtimeMinutes: downtimeMinutes(row, now),
      upcomingBookings: upcoming.flatMap((allocation) =>
        allocation.item
          ? [
              {
                bookingId: allocation.item.booking.id,
                reference: allocation.item.booking.reference,
                customerName: customerName(allocation.item.booking.customer),
                startsAt: allocation.startsAt.toISOString(),
                endsAt: allocation.endsAt.toISOString(),
              },
            ]
          : [],
      ),
    };
  }
}

/** Minutes a unit was out of service for one work order; null if it never was. */
function downtimeMinutes(
  row: {
    outOfService: boolean;
    status: string;
    startedAt: Date | null;
    completedAt: Date | null;
  },
  now = new Date(),
): number | null {
  if (!row.outOfService || !row.startedAt) return null;
  const until = row.completedAt ?? (row.status === 'IN_PROGRESS' ? now : null);
  if (!until) return null;
  return Math.max(0, Math.round((until.getTime() - row.startedAt.getTime()) / 60_000));
}
