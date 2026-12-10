import { Prisma } from '@rentflow/database';
import {
  MaintenanceErrorCodes,
  type MaintenanceRequestInfo,
  type MaintenanceUnit,
  type WorkOrderSummary,
} from '@rentflow/types';
import type { TenantTx } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';
import { canUseBranch, invalid } from '../../catalog/application/catalog.support.js';

export const unitInclude = {
  asset: {
    select: {
      id: true,
      assetTag: true,
      operationalStatus: true,
      productId: true,
      product: { select: { name: true } },
    },
  },
  resource: {
    select: {
      id: true,
      name: true,
      status: true,
      productId: true,
      product: { select: { name: true } },
    },
  },
} as const;

type UnitRow = Prisma.MaintenanceWorkOrderGetPayload<{ include: typeof unitInclude }>;

export function toUnit(row: Pick<UnitRow, 'asset' | 'resource'>): MaintenanceUnit {
  if (row.asset) {
    return {
      kind: 'ASSET',
      id: row.asset.id,
      label: row.asset.assetTag,
      productId: row.asset.productId,
      productName: row.asset.product.name,
      status: row.asset.operationalStatus,
    };
  }
  if (row.resource) {
    return {
      kind: 'RESOURCE',
      id: row.resource.id,
      label: row.resource.name,
      productId: row.resource.productId,
      productName: row.resource.product.name,
      status: row.resource.status,
    };
  }
  // The database requires one of the two.
  throw new Error('Maintenance record without a unit');
}

export const requestInclude = {
  ...unitInclude,
  branch: { select: { id: true, name: true } },
  workOrders: {
    select: { id: true, number: true, status: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.MaintenanceRequestInclude;
export type RequestRow = Prisma.MaintenanceRequestGetPayload<{ include: typeof requestInclude }>;

const person = (id: string | null, names: Map<string, string>) =>
  id ? { id, name: names.get(id) ?? '' } : null;

export const toRequest = (row: RequestRow, names: Map<string, string>): MaintenanceRequestInfo => ({
  id: row.id,
  number: row.number,
  branch: row.branch,
  unit: toUnit(row),
  source: row.source,
  damageReportId: row.damageReportId,
  title: row.title,
  description: row.description,
  priority: row.priority,
  status: row.status,
  resolution: row.resolution,
  reportedBy: person(row.reportedById, names),
  closedBy: person(row.closedById, names),
  closedAt: row.closedAt?.toISOString() ?? null,
  workOrders: row.workOrders,
  createdAt: row.createdAt.toISOString(),
});

export const orderInclude = {
  ...unitInclude,
  branch: { select: { id: true, name: true, timezone: true } },
  costs: { select: { amount: true } },
} satisfies Prisma.MaintenanceWorkOrderInclude;
export type OrderRow = Prisma.MaintenanceWorkOrderGetPayload<{ include: typeof orderInclude }>;

export const sumCosts = (costs: readonly { amount: Prisma.Decimal }[]): Prisma.Decimal =>
  costs.reduce((sum, cost) => sum.add(cost.amount), new Prisma.Decimal(0));

export const toOrderSummary = (
  row: OrderRow,
  names: Map<string, string>,
  place: { timezone: string; currency: string },
): WorkOrderSummary => ({
  id: row.id,
  number: row.number,
  branch: { id: row.branch.id, name: row.branch.name },
  timezone: row.branch.timezone ?? place.timezone,
  unit: toUnit(row),
  type: row.type,
  status: row.status,
  priority: row.priority,
  title: row.title,
  outOfService: row.outOfService,
  notReserved: row.outOfService && row.status === 'SCHEDULED' && row.blockId === null,
  assignedTo: person(row.assignedToId, names),
  plannedStart: row.plannedStart.toISOString(),
  plannedEnd: row.plannedEnd.toISOString(),
  startedAt: row.startedAt?.toISOString() ?? null,
  completedAt: row.completedAt?.toISOString() ?? null,
  outcome: row.outcome,
  totalCost: sumCosts(row.costs).toFixed(2),
  currency: place.currency,
  createdAt: row.createdAt.toISOString(),
});

export { person as maintenancePerson };

export type UnitTarget = { assetId: string } | { resourceId: string };

export const targetOf = (row: { assetId: string | null; resourceId: string | null }): UnitTarget =>
  row.assetId ? { assetId: row.assetId } : { resourceId: row.resourceId as string };

export interface ResolvedUnit {
  target: UnitTarget;
  branchId: string;
  label: string;
  /** An asset's operational status, or a resource's status. */
  status: string;
}

/**
 * The asset or resource named, if this person reaches its branch. Anything
 * else answers as if it did not exist.
 */
export async function resolveUnit(
  tx: TenantTx,
  tenantId: string,
  principal: Principal,
  input: { assetId?: string | undefined; resourceId?: string | undefined },
): Promise<ResolvedUnit> {
  if (input.assetId) {
    const asset = await tx.asset.findFirst({
      where: { tenantId, id: input.assetId },
      select: { id: true, branchId: true, assetTag: true, operationalStatus: true },
    });
    if (!asset || !canUseBranch(principal, asset.branchId)) {
      throw invalid('assetId', 'That asset was not found');
    }
    return {
      target: { assetId: asset.id },
      branchId: asset.branchId,
      label: asset.assetTag,
      status: asset.operationalStatus,
    };
  }
  const resource = await tx.bookableResource.findFirst({
    where: { tenantId, id: input.resourceId ?? '' },
    select: { id: true, branchId: true, name: true, status: true },
  });
  if (!resource || !canUseBranch(principal, resource.branchId)) {
    throw invalid('resourceId', 'That resource was not found');
  }
  return {
    target: { resourceId: resource.id },
    branchId: resource.branchId,
    label: resource.name,
    status: resource.status,
  };
}

/** Holds the unit's row until the transaction ends, so nothing slips in between a check and a write. */
export async function lockUnit(tx: TenantTx, tenantId: string, target: UnitTarget): Promise<void> {
  if ('assetId' in target) {
    await tx.$queryRaw`SELECT id FROM assets WHERE tenant_id = ${tenantId}::uuid AND id = ${target.assetId}::uuid FOR UPDATE`;
  } else {
    await tx.$queryRaw`SELECT id FROM bookable_resources WHERE tenant_id = ${tenantId}::uuid AND id = ${target.resourceId}::uuid FOR UPDATE`;
  }
}

/**
 * Refuses when anything else holds the unit in a window: a booking, a hold, or
 * another block. The message names the bookings, so staff know what to move.
 */
export async function assertWindowFree(
  tx: TenantTx,
  tenantId: string,
  target: UnitTarget,
  startsAt: Date,
  endsAt: Date,
  exceptBlockId: string | null,
): Promise<void> {
  const clashes = await tx.bookingAllocation.findMany({
    where: {
      tenantId,
      active: true,
      ...target,
      startsAt: { lt: endsAt },
      endsAt: { gt: startsAt },
      ...(exceptBlockId ? { id: { not: exceptBlockId } } : {}),
    },
    select: {
      kind: true,
      item: { select: { booking: { select: { reference: true } } } },
    },
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    take: 10,
  });
  if (clashes.length === 0) return;
  const references = [
    ...new Set(clashes.flatMap((clash) => (clash.item ? [clash.item.booking.reference] : []))),
  ];
  const what =
    references.length > 0
      ? `It is booked then (${references.join(', ')}).`
      : 'Another block already takes part of that time.';
  throw new AppException(
    409,
    MaintenanceErrorCodes.UNIT_BOOKED,
    `The unit cannot be taken out of service for that time. ${what} Move the booking, choose another time, or plan the work without taking the unit out of service.`,
    references.map((reference) => ({ path: 'plannedStart', message: reference })),
  );
}

export const wrongStatus = (message: string) =>
  new AppException(409, MaintenanceErrorCodes.WRONG_STATUS, message);
