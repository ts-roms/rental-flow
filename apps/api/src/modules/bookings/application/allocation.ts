import { BookingErrorCodes, type AvailabilityUnit, type InventoryModel } from '@rentflow/types';
import type { TenantTx } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import { invalid } from '../../catalog/application/catalog.support.js';
import { peakUsage, scheduleIssues, type ScheduleWindow } from '../domain/availability.js';

export const notAvailable = (message: string) =>
  new AppException(409, BookingErrorCodes.NOT_AVAILABLE, message);

export interface UnitQuery {
  product: { id: string; name: string; inventoryModel: InventoryModel };
  variantId: string | null;
  branchId: string;
  /** The rental itself, which is what opening times are checked against. */
  start: Date;
  end: Date;
  /** The rental widened by its buffers, which is what is taken out of availability. */
  from: Date;
  until: Date;
  timezone: string;
  /** Leave this booking's own allocations out, when it is being moved. */
  excludeBookingId?: string;
  /**
   * Lock the rows that availability is decided on until the transaction ends.
   * Two requests for the same units then run one after the other, and the
   * second sees what the first took.
   */
  lock: boolean;
  /** Skip the resources' opening times (staff override). */
  ignoreSchedule?: boolean;
}

export interface Measured {
  total: number;
  available: number;
  /** Assets or resources, free ones first. Empty for counted stock. */
  units: AvailabilityUnit[];
  scheduleIssues: string[];
  /** The stock row, for counted stock. */
  balanceId: string | null;
}

const overlapping = (query: UnitQuery) => ({
  active: true,
  startsAt: { lt: query.until },
  endsAt: { gt: query.from },
  ...(query.excludeBookingId ? { NOT: { item: { bookingId: query.excludeBookingId } } } : {}),
});

/** What exists and what is free for a period, for any inventory model. */
export async function measure(tx: TenantTx, tenantId: string, query: UnitQuery): Promise<Measured> {
  switch (query.product.inventoryModel) {
    case 'SERIALIZED':
      return measureAssets(tx, tenantId, query);
    case 'RESOURCE':
      return measureResources(tx, tenantId, query);
    case 'QUANTITY':
      return measureStock(tx, tenantId, query);
  }
}

async function measureAssets(tx: TenantTx, tenantId: string, query: UnitQuery): Promise<Measured> {
  const { product, variantId, branchId } = query;
  if (query.lock) {
    await tx.$queryRaw`
      SELECT id FROM assets
       WHERE tenant_id = ${tenantId}::uuid AND product_id = ${product.id}::uuid
         AND branch_id = ${branchId}::uuid
       ORDER BY id
         FOR UPDATE`;
  }
  const assets = await tx.asset.findMany({
    where: {
      tenantId,
      productId: product.id,
      branchId,
      operationalStatus: 'AVAILABLE',
      ...(variantId ? { variantId } : {}),
    },
    select: { id: true, assetTag: true },
    orderBy: [{ assetTag: 'asc' }, { id: 'asc' }],
  });
  const busy = await tx.bookingAllocation.findMany({
    where: { tenantId, assetId: { in: assets.map((asset) => asset.id) }, ...overlapping(query) },
    select: { assetId: true },
  });
  // A unit still out past its return time has no known return, so it is not
  // promised to anyone new until it is back.
  const overdue = await tx.rentalItem.findMany({
    where: {
      tenantId,
      assetId: { in: assets.map((asset) => asset.id) },
      rental: { status: 'ACTIVE', dueAt: { lt: new Date() } },
    },
    select: { assetId: true },
  });
  const taken = new Set([...busy, ...overdue].map((row) => row.assetId));
  const units = assets.map((asset) => ({
    id: asset.id,
    label: asset.assetTag,
    free: !taken.has(asset.id),
  }));
  return summarise(units, []);
}

async function measureResources(
  tx: TenantTx,
  tenantId: string,
  query: UnitQuery,
): Promise<Measured> {
  const { product, branchId } = query;
  if (query.lock) {
    await tx.$queryRaw`
      SELECT id FROM bookable_resources
       WHERE tenant_id = ${tenantId}::uuid AND product_id = ${product.id}::uuid
         AND branch_id = ${branchId}::uuid
       ORDER BY id
         FOR UPDATE`;
  }
  const resources = await tx.bookableResource.findMany({
    where: { tenantId, productId: product.id, branchId, status: 'ACTIVE' },
    select: {
      id: true,
      name: true,
      schedules: {
        select: { dayOfWeek: true, opensMinute: true, closesMinute: true, slotMinutes: true },
      },
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
  const busy = await tx.bookingAllocation.findMany({
    where: {
      tenantId,
      resourceId: { in: resources.map((resource) => resource.id) },
      ...overlapping(query),
    },
    select: { resourceId: true },
  });
  const taken = new Set(busy.map((row) => row.resourceId));
  const reasons: string[] = [];
  const units = resources.map((resource) => {
    const closed = query.ignoreSchedule
      ? []
      : scheduleIssues(
          resource.schedules as ScheduleWindow[],
          query.start,
          query.end,
          query.timezone,
        );
    for (const reason of closed) if (!reasons.includes(reason)) reasons.push(reason);
    return {
      id: resource.id,
      label: resource.name,
      free: closed.length === 0 && !taken.has(resource.id),
    };
  });
  // Opening times are worth reporting only when they are what stands in the way.
  const openSomewhere = units.some((unit) => unit.free);
  return summarise(units, openSomewhere ? [] : reasons);
}

async function measureStock(tx: TenantTx, tenantId: string, query: UnitQuery): Promise<Measured> {
  const { product, variantId, branchId } = query;
  if (query.lock) {
    await tx.$queryRaw`
      SELECT id FROM inventory_balances
       WHERE tenant_id = ${tenantId}::uuid AND product_id = ${product.id}::uuid
         AND branch_id = ${branchId}::uuid
         AND variant_id IS NOT DISTINCT FROM ${variantId}::uuid
         FOR UPDATE`;
  }
  const balance = await tx.inventoryBalance.findFirst({
    where: { tenantId, productId: product.id, branchId, variantId },
    select: { id: true, quantityTotal: true, quantityUnavailable: true },
  });
  if (!balance) {
    return { total: 0, available: 0, units: [], scheduleIssues: [], balanceId: null };
  }
  const total = Math.max(0, balance.quantityTotal - balance.quantityUnavailable);
  const peak = await stockInUse(tx, tenantId, balance.id, query.from, query.until, query);
  return {
    total,
    available: Math.max(0, total - peak),
    units: [],
    scheduleIssues: [],
    balanceId: balance.id,
  };
}

/** The most units of a stock row that bookings hold at one moment in a window. */
export async function stockInUse(
  tx: TenantTx,
  tenantId: string,
  balanceId: string,
  from: Date,
  until: Date,
  options: { excludeBookingId?: string } = {},
): Promise<number> {
  const rows = await tx.bookingAllocation.findMany({
    where: {
      tenantId,
      balanceId,
      active: true,
      startsAt: { lt: until },
      endsAt: { gt: from },
      ...(options.excludeBookingId
        ? { NOT: { item: { bookingId: options.excludeBookingId } } }
        : {}),
    },
    select: { startsAt: true, endsAt: true, quantity: true },
  });
  return peakUsage(
    rows.map((row) => ({
      start: row.startsAt.getTime(),
      end: row.endsAt.getTime(),
      quantity: row.quantity,
    })),
    { start: from.getTime(), end: until.getTime() },
  );
}

function summarise(units: AvailabilityUnit[], reasons: string[]): Measured {
  const ordered = [...units.filter((unit) => unit.free), ...units.filter((unit) => !unit.free)];
  return {
    total: units.length,
    available: units.filter((unit) => unit.free).length,
    units: ordered,
    scheduleIssues: reasons,
    balanceId: null,
  };
}

export interface AllocationRequest extends Omit<UnitQuery, 'lock'> {
  itemId: string;
  quantity: number;
  /** Units the caller insists on. Empty: the system chooses. */
  unitIds: readonly string[];
  /** Units to choose first when they are free, such as those a booking already had. */
  preferredUnitIds?: readonly string[];
  actorId: string | null;
  /** Where to point a validation error, such as "items.0". */
  path: string;
}

const NOUN: Record<InventoryModel, [string, string]> = {
  SERIALIZED: ['item', 'items'],
  RESOURCE: ['resource', 'resources'],
  QUANTITY: ['unit', 'units'],
};

/**
 * Sets units aside for a booking item, or refuses with 409 when too few are
 * free. Runs inside the caller's transaction with the deciding rows locked, so
 * concurrent requests cannot both take the last unit. The exclusion
 * constraints on booking_allocations are the backstop if this logic is ever
 * wrong.
 */
export async function allocate(
  tx: TenantTx,
  tenantId: string,
  request: AllocationRequest,
): Promise<void> {
  const { product, quantity } = request;
  const measured = await measure(tx, tenantId, { ...request, lock: true });
  const [one, many] = NOUN[product.inventoryModel];
  const short = () => {
    if (measured.scheduleIssues.length > 0) {
      return notAvailable(`${product.name}: ${measured.scheduleIssues.join(' ')}`);
    }
    const free = measured.available;
    return notAvailable(
      free === 0
        ? `${product.name} is not available for this period.`
        : `Only ${free} ${free === 1 ? one : many} of ${product.name} ${free === 1 ? 'is' : 'are'} free for this period, and ${quantity} ${quantity === 1 ? 'was' : 'were'} asked for.`,
    );
  };
  const base = {
    tenantId,
    bookingItemId: request.itemId,
    startsAt: request.from,
    endsAt: request.until,
    createdById: request.actorId,
  };

  if (product.inventoryModel === 'QUANTITY') {
    if (request.unitIds.length > 0) {
      throw invalid(`${request.path}.unitIds`, 'Counted stock has no individual units to choose');
    }
    if (!measured.balanceId) {
      throw invalid(`${request.path}.productId`, `${product.name} has no stock at this branch`);
    }
    if (measured.available < quantity) throw short();
    await tx.bookingAllocation.create({
      data: { ...base, kind: 'QUANTITY', balanceId: measured.balanceId, quantity },
    });
    return;
  }

  let chosen: string[];
  if (request.unitIds.length > 0) {
    const known = new Map(measured.units.map((unit) => [unit.id, unit]));
    const unknown = request.unitIds.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      throw invalid(
        `${request.path}.unitIds`,
        `Choose ${many} of this product that are in service at this branch`,
      );
    }
    const taken = request.unitIds.filter((id) => !known.get(id)?.free);
    if (taken.length > 0) {
      const names = taken.map((id) => known.get(id)?.label).join(', ');
      throw notAvailable(
        measured.scheduleIssues.length > 0
          ? `${product.name}: ${measured.scheduleIssues.join(' ')}`
          : `${names} ${taken.length === 1 ? 'is' : 'are'} not free for this period.`,
      );
    }
    chosen = [...request.unitIds];
  } else {
    if (measured.available < quantity) throw short();
    const free = measured.units.filter((unit) => unit.free).map((unit) => unit.id);
    const preferred = (request.preferredUnitIds ?? []).filter((id) => free.includes(id));
    chosen = [...preferred, ...free.filter((id) => !preferred.includes(id))].slice(0, quantity);
  }

  await tx.bookingAllocation.createMany({
    data: chosen.map((id) =>
      product.inventoryModel === 'SERIALIZED'
        ? { ...base, kind: 'ASSET' as const, assetId: id }
        : { ...base, kind: 'RESOURCE' as const, resourceId: id },
    ),
  });
}

/** True when a database error is one of the double-booking exclusion constraints. */
export function isOverlapViolation(error: unknown): boolean {
  const seen = new Set<unknown>();
  const visit = (value: unknown, depth: number): boolean => {
    if (!value || typeof value !== 'object' || seen.has(value) || depth > 5) return false;
    seen.add(value);
    const record = value as Record<string, unknown>;
    if (record.code === '23P01') return true;
    const message = typeof record.message === 'string' ? record.message : '';
    if (
      message.includes('23P01') ||
      /booking_allocations_no_(asset|resource)_overlap/.test(message)
    ) {
      return true;
    }
    return ['cause', 'meta', 'originalError', 'driverAdapterError'].some((key) =>
      visit(record[key], depth + 1),
    );
  };
  return visit(error, 0);
}

/**
 * Refuses a change that would pull a unit out from under a booking that has
 * not finished: retiring or moving an asset, deleting a resource.
 */
export async function assertNotBooked(
  tx: TenantTx,
  tenantId: string,
  target: { assetId: string } | { resourceId: string },
  action: string,
  now = new Date(),
): Promise<void> {
  const upcoming = await tx.bookingAllocation.count({
    where: { tenantId, ...target, active: true, kind: { not: 'BLOCK' }, endsAt: { gt: now } },
  });
  if (upcoming > 0) {
    throw new AppException(
      409,
      'IN_USE',
      `This has ${upcoming} current or upcoming ${upcoming === 1 ? 'booking' : 'bookings'}. Move or cancel ${upcoming === 1 ? 'it' : 'them'} before you ${action}.`,
    );
  }
}
