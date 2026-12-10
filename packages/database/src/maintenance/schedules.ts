import type { Prisma, PrismaClient } from '../generated/client.js';

type Tx = Prisma.TransactionClient;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Work raised from a schedule is planned for this hour of the due day, branch time. */
const PLANNED_HOUR = 9;

/** The next number in one of a business's own sequences, such as work orders. */
export async function nextTenantNumber(
  tx: Tx,
  tenantId: string,
  name: string,
  prefix: string,
): Promise<string> {
  const counter = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO tenant_counters (tenant_id, name, value)
    VALUES (${tenantId}::uuid, ${name}, 1)
    ON CONFLICT (tenant_id, name) DO UPDATE SET value = tenant_counters.value + 1
    RETURNING value`;
  return `${prefix}-${String(counter[0]?.value ?? 0).padStart(6, '0')}`;
}

/** How far a timezone is ahead of UTC at one moment, in milliseconds. */
function zoneOffsetMs(instant: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(instant);
  const part = (type: string) => Number(parts.find((entry) => entry.type === type)?.value ?? 0);
  const local = Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second'),
  );
  return local - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The moment a wall-clock hour of a calendar day happens in a timezone. */
export function localHour(day: Date, hour: number, timezone: string): Date {
  const guess = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hour));
  return new Date(guess.getTime() - zoneOffsetMs(guess, timezone));
}

/** The calendar day it is in a timezone, as a date at midnight UTC. */
export function localDay(instant: Date, timezone: string): Date {
  const shifted = new Date(instant.getTime() + zoneOffsetMs(instant, timezone));
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
}

const shiftDays = (day: Date, days: number): Date => new Date(day.getTime() + days * DAY_MS);

export interface RaisedWorkOrder {
  id: string;
  number: string;
  /** False when the unit is booked in the planned window, so the time was not kept free. */
  reserved: boolean;
}

/**
 * Raises the work order for a schedule's coming due date, unless one is
 * already waiting or under way. When the work takes the unit out of service,
 * the planned time is kept out of booking; if the unit is already booked then,
 * the work order is raised anyway and marked as not reserved, for a person to
 * move.
 *
 * Returns null when there is nothing to raise.
 */
export async function raiseWorkOrderForSchedule(
  tx: Tx,
  tenantId: string,
  scheduleId: string,
  now: Date,
  createdById: string | null = null,
): Promise<RaisedWorkOrder | null> {
  // One at a time per schedule: the lock is held until the transaction ends.
  await tx.$queryRaw`
    SELECT id FROM maintenance_schedules
     WHERE tenant_id = ${tenantId}::uuid AND id = ${scheduleId}::uuid FOR UPDATE`;
  const schedule = await tx.maintenanceSchedule.findFirst({
    where: { tenantId, id: scheduleId, active: true },
    include: {
      asset: { select: { id: true, branchId: true, operationalStatus: true } },
      resource: { select: { id: true, branchId: true, status: true } },
      tenant: { select: { timezone: true } },
    },
  });
  if (!schedule) return null;
  const branchId = schedule.asset?.branchId ?? schedule.resource?.branchId;
  if (!branchId) return null;
  // Nothing is planned for a unit that is gone for good.
  if (schedule.asset && ['RETIRED', 'LOST'].includes(schedule.asset.operationalStatus)) return null;
  if (schedule.resource?.status === 'INACTIVE') return null;
  const open = await tx.maintenanceWorkOrder.count({
    where: { tenantId, scheduleId, status: { in: ['SCHEDULED', 'IN_PROGRESS'] } },
  });
  if (open > 0) return null;

  const branch = await tx.branch.findFirst({
    where: { tenantId, id: branchId },
    select: { timezone: true },
  });
  const timezone = branch?.timezone ?? schedule.tenant.timezone;
  let plannedStart = localHour(schedule.nextDueOn, PLANNED_HOUR, timezone);
  if (plannedStart <= now) {
    // Already late: plan it for the next full hour.
    plannedStart = new Date(Math.ceil((now.getTime() + 1) / 3_600_000) * 3_600_000);
  }
  const plannedEnd = new Date(plannedStart.getTime() + schedule.durationMinutes * 60_000);
  const target = schedule.assetId
    ? { assetId: schedule.assetId }
    : { resourceId: schedule.resourceId };

  let blockId: string | null = null;
  if (schedule.outOfService) {
    // Lock the unit so a booking cannot slip in between the check and the insert.
    if (schedule.assetId) {
      await tx.$queryRaw`SELECT id FROM assets WHERE tenant_id = ${tenantId}::uuid AND id = ${schedule.assetId}::uuid FOR UPDATE`;
    } else {
      await tx.$queryRaw`SELECT id FROM bookable_resources WHERE tenant_id = ${tenantId}::uuid AND id = ${schedule.resourceId}::uuid FOR UPDATE`;
    }
    const clash = await tx.bookingAllocation.count({
      where: {
        tenantId,
        active: true,
        ...target,
        startsAt: { lt: plannedEnd },
        endsAt: { gt: plannedStart },
      },
    });
    if (clash === 0) {
      const block = await tx.bookingAllocation.create({
        data: {
          tenantId,
          kind: 'BLOCK',
          ...target,
          startsAt: plannedStart,
          endsAt: plannedEnd,
          reason: `Maintenance: ${schedule.title}`,
          createdById,
        },
        select: { id: true },
      });
      blockId = block.id;
    }
  }

  const number = await nextTenantNumber(tx, tenantId, 'work_order', 'WO');
  const order = await tx.maintenanceWorkOrder.create({
    data: {
      tenantId,
      number,
      branchId,
      ...target,
      scheduleId,
      type: schedule.type,
      title: schedule.title,
      instructions: schedule.instructions,
      outOfService: schedule.outOfService,
      plannedStart,
      plannedEnd,
      blockId,
      createdById,
    },
    select: { id: true, number: true },
  });
  return { ...order, reserved: !schedule.outOfService || blockId !== null };
}

/**
 * Raises work orders for every schedule that is coming due, across all active
 * businesses. Each schedule is handled in its own transaction, so one that
 * fails does not hold the others back.
 */
export async function raiseDueWorkOrders(
  db: PrismaClient,
  now = new Date(),
): Promise<{ raised: number; failed: number }> {
  // A day of slack covers every timezone; the lead time is checked per row.
  const horizon = shiftDays(now, 91);
  const candidates = await db.maintenanceSchedule.findMany({
    where: {
      active: true,
      nextDueOn: { lte: horizon },
      tenant: { status: 'ACTIVE' },
      workOrders: { none: { status: { in: ['SCHEDULED', 'IN_PROGRESS'] } } },
    },
    select: { id: true, tenantId: true, nextDueOn: true, leadDays: true },
    orderBy: [{ nextDueOn: 'asc' }, { id: 'asc' }],
    take: 500,
  });
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  let raised = 0;
  let failed = 0;
  for (const schedule of candidates) {
    if (shiftDays(schedule.nextDueOn, -schedule.leadDays) > shiftDays(today, 1)) continue;
    try {
      const order = await db.$transaction((tx) =>
        raiseWorkOrderForSchedule(tx, schedule.tenantId, schedule.id, now),
      );
      if (order) raised += 1;
    } catch {
      failed += 1;
    }
  }
  return { raised, failed };
}
