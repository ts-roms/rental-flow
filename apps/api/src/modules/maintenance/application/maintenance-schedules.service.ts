import { Injectable } from '@nestjs/common';
import { raiseWorkOrderForSchedule, type Prisma } from '@rentflow/database';
import type { MaintenanceScheduleInfo, WorkOrderDetail } from '@rentflow/types';
import type {
  MaintenanceScheduleInput,
  MaintenanceScheduleQuery,
  MaintenanceScheduleUpdateInput,
} from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { canUseBranch, conflict, notFound } from '../../catalog/application/catalog.support.js';
import { MaintenanceService } from './maintenance.service.js';
import { resolveUnit, toUnit } from './maintenance.support.js';

const include = {
  asset: {
    select: {
      id: true,
      assetTag: true,
      operationalStatus: true,
      productId: true,
      product: { select: { name: true } },
      branch: { select: { id: true, name: true } },
    },
  },
  resource: {
    select: {
      id: true,
      name: true,
      status: true,
      productId: true,
      product: { select: { name: true } },
      branch: { select: { id: true, name: true } },
    },
  },
  workOrders: {
    where: { status: { in: ['SCHEDULED', 'IN_PROGRESS'] } },
    select: { id: true, number: true, status: true },
    take: 1,
  },
} satisfies Prisma.MaintenanceScheduleInclude;
type Row = Prisma.MaintenanceScheduleGetPayload<{ include: typeof include }>;

const day = (date: Date): string => date.toISOString().slice(0, 10);
const asDate = (value: string): Date => new Date(`${value}T00:00:00Z`);

const branchOf = (row: Row) => row.asset?.branch ?? row.resource?.branch ?? null;

const toInfo = (row: Row): MaintenanceScheduleInfo => ({
  id: row.id,
  unit: toUnit(row),
  branch: branchOf(row) ?? { id: '', name: '' },
  title: row.title,
  instructions: row.instructions,
  type: row.type,
  intervalDays: row.intervalDays,
  durationMinutes: row.durationMinutes,
  outOfService: row.outOfService,
  leadDays: row.leadDays,
  nextDueOn: day(row.nextDueOn),
  lastDoneOn: row.lastDoneOn ? day(row.lastDoneOn) : null,
  active: row.active,
  openWorkOrder: row.workOrders[0] ?? null,
  createdAt: row.createdAt.toISOString(),
});

/**
 * Preventive maintenance that comes round every so many days. The worker
 * raises the work order when a schedule comes due; staff can also raise it
 * early by hand.
 */
@Injectable()
export class MaintenanceSchedulesService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly maintenance: MaintenanceService,
  ) {}

  list(principal: Principal, query: MaintenanceScheduleQuery): Promise<MaintenanceScheduleInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const rows = await tx.maintenanceSchedule.findMany({
        where: {
          tenantId,
          ...(query.assetId ? { assetId: query.assetId } : {}),
          ...(query.resourceId ? { resourceId: query.resourceId } : {}),
          ...(query.active === undefined ? {} : { active: query.active }),
        },
        include,
        orderBy: [{ active: 'desc' }, { nextDueOn: 'asc' }, { id: 'asc' }],
        take: 500,
      });
      return rows
        .filter((row) => {
          const branch = branchOf(row);
          return branch !== null && canUseBranch(principal, branch.id);
        })
        .map(toInfo);
    });
  }

  create(principal: Principal, input: MaintenanceScheduleInput): Promise<MaintenanceScheduleInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const unit = await resolveUnit(tx, tenantId, principal, input);
      const row = await tx.maintenanceSchedule.create({
        data: {
          tenantId,
          ...unit.target,
          title: input.title,
          instructions: input.instructions,
          type: input.type,
          intervalDays: input.intervalDays,
          durationMinutes: input.durationMinutes,
          outOfService: input.outOfService,
          leadDays: input.leadDays,
          nextDueOn: asDate(input.nextDueOn),
          active: input.active,
          createdById: principal.userId,
        },
        select: { id: true },
      });
      await this.audit.record(tx, {
        action: 'maintenance.schedule_created',
        entityType: 'maintenance_schedule',
        entityId: row.id,
        metadata: { unit: unit.label, title: input.title, intervalDays: input.intervalDays },
      });
      return toInfo(await this.find(tx, tenantId, principal, row.id));
    });
  }

  update(
    principal: Principal,
    id: string,
    input: MaintenanceScheduleUpdateInput,
  ): Promise<MaintenanceScheduleInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      await this.find(tx, tenantId, principal, id);
      const { nextDueOn, ...rest } = input;
      const data: Prisma.MaintenanceScheduleUpdateManyMutationInput = {
        ...Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined)),
        ...(nextDueOn ? { nextDueOn: asDate(nextDueOn) } : {}),
      };
      await tx.maintenanceSchedule.updateMany({ where: { tenantId, id }, data });
      await this.audit.record(tx, {
        action: 'maintenance.schedule_updated',
        entityType: 'maintenance_schedule',
        entityId: id,
        metadata: { changed: Object.keys(data) },
      });
      return toInfo(await this.find(tx, tenantId, principal, id));
    });
  }

  /** Removes a schedule. Work orders it raised stay as they are. */
  remove(principal: Principal, id: string): Promise<void> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const row = await this.find(tx, tenantId, principal, id);
      if (row.workOrders.length > 0) {
        throw conflict(
          'A work order raised from this schedule is still open. Complete or cancel it first, or switch the schedule off instead.',
        );
      }
      // Finished work orders keep their place in the unit's history without it.
      await tx.maintenanceWorkOrder.updateMany({
        where: { tenantId, scheduleId: id },
        data: { scheduleId: null },
      });
      await tx.maintenanceSchedule.deleteMany({ where: { tenantId, id } });
      await this.audit.record(tx, {
        action: 'maintenance.schedule_removed',
        entityType: 'maintenance_schedule',
        entityId: id,
        metadata: { title: row.title },
      });
    });
  }

  /** Raises the work order for the coming due date now, without waiting for the lead time. */
  raise(principal: Principal, id: string, now = new Date()): Promise<WorkOrderDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const row = await this.find(tx, tenantId, principal, id);
      if (!row.active) throw conflict('This schedule is switched off.');
      if (row.workOrders.length > 0) {
        throw conflict('A work order for this schedule is already open.');
      }
      const order = await raiseWorkOrderForSchedule(tx, tenantId, id, now, principal.userId);
      if (!order) {
        throw conflict('No work can be planned for this unit: it is retired, lost, or inactive.');
      }
      await this.audit.record(tx, {
        action: 'maintenance.work_order_created',
        entityType: 'maintenance_work_order',
        entityId: order.id,
        metadata: { number: order.number, scheduleId: id, reserved: order.reserved },
      });
      return this.maintenance.orderDetail(tx, tenantId, principal, order.id);
    });
  }

  private async find(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    id: string,
  ): Promise<Row> {
    const row = await tx.maintenanceSchedule.findFirst({ where: { tenantId, id }, include });
    const branch = row ? branchOf(row) : null;
    if (!row || !branch || !canUseBranch(principal, branch.id)) throw notFound('schedule');
    return row;
  }
}
