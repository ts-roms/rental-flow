import type { Prisma } from '@rentflow/database';
import {
  ErrorCodes,
  type AllocationInfo,
  type BookingItemInfo,
  type BookingSummary,
  type PricingSnapshot,
} from '@rentflow/types';
import type { TenantTx } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import { customerName } from '../../customers/application/customers.service.js';

export const forbidden = (message: string) => new AppException(403, ErrorCodes.FORBIDDEN, message);

/** The timezone a branch keeps, and the currency the business charges in. */
export async function placeOf(
  tx: TenantTx,
  tenantId: string,
  branchId: string,
): Promise<{ timezone: string; currency: string }> {
  const [tenant, branch] = await Promise.all([
    tx.tenant.findUnique({ where: { id: tenantId }, select: { timezone: true, currency: true } }),
    tx.branch.findFirst({ where: { tenantId, id: branchId }, select: { timezone: true } }),
  ]);
  return {
    timezone: branch?.timezone ?? tenant?.timezone ?? 'Asia/Manila',
    currency: tenant?.currency ?? 'PHP',
  };
}

export async function tenantTimezone(tx: TenantTx, tenantId: string): Promise<string> {
  const tenant = await tx.tenant.findUnique({
    where: { id: tenantId },
    select: { timezone: true },
  });
  return tenant?.timezone ?? 'Asia/Manila';
}

const customerSelect = {
  select: {
    id: true,
    type: true,
    firstName: true,
    lastName: true,
    companyName: true,
    email: true,
    phone: true,
  },
} as const;

export const summaryInclude = {
  customer: customerSelect,
  branch: { select: { id: true, name: true, timezone: true } },
  items: {
    select: { quantity: true, product: { select: { name: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.BookingInclude;

export type SummaryRow = Prisma.BookingGetPayload<{ include: typeof summaryInclude }>;

export const toSummary = (row: SummaryRow, fallbackTimezone: string): BookingSummary => ({
  id: row.id,
  reference: row.reference,
  status: row.status,
  channel: row.channel,
  customer: { id: row.customer.id, displayName: customerName(row.customer) },
  branch: { id: row.branch.id, name: row.branch.name },
  startsAt: row.startsAt.toISOString(),
  endsAt: row.endsAt.toISOString(),
  timezone: row.branch.timezone ?? fallbackTimezone,
  currency: row.currency,
  totalAmount: row.totalAmount.toFixed(2),
  itemSummary: row.items
    .map((item) =>
      item.quantity > 1 ? `${item.product.name} × ${item.quantity}` : item.product.name,
    )
    .join(', '),
  holdExpiresAt: row.holdExpiresAt?.toISOString() ?? null,
  recurrenceId: row.recurrenceId,
  createdAt: row.createdAt.toISOString(),
});

export const itemInclude = {
  product: { select: { id: true, name: true, inventoryModel: true } },
  variant: { select: { id: true, name: true } },
  allocations: {
    include: {
      asset: { select: { assetTag: true } },
      resource: { select: { name: true } },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.BookingItemInclude;

export type ItemRow = Prisma.BookingItemGetPayload<{ include: typeof itemInclude }>;

const toAllocation = (row: ItemRow['allocations'][number]): AllocationInfo => ({
  id: row.id,
  kind: row.kind,
  label:
    row.asset?.assetTag ??
    row.resource?.name ??
    `${row.quantity} ${row.quantity === 1 ? 'unit' : 'units'}`,
  assetId: row.assetId,
  resourceId: row.resourceId,
  quantity: row.quantity,
  startsAt: row.startsAt.toISOString(),
  endsAt: row.endsAt.toISOString(),
  active: row.active,
});

export const toItem = (row: ItemRow): BookingItemInfo => ({
  id: row.id,
  product: row.product,
  variant: row.variant,
  quantity: row.quantity,
  startsAt: row.startsAt.toISOString(),
  endsAt: row.endsAt.toISOString(),
  rentalCharges: row.rentalCharges.toFixed(2),
  depositAmount: row.depositAmount.toFixed(2),
  totalAmount: row.totalAmount.toFixed(2),
  pricing: row.pricingSnapshot as unknown as PricingSnapshot,
  // What the item holds now. Units given up by a reschedule are history, not shown.
  allocations: row.allocations.filter((allocation) => allocation.active).map(toAllocation),
});

/** Locks one booking until the transaction ends, so two changes to it cannot interleave. */
export async function lockBooking(tx: TenantTx, tenantId: string, id: string): Promise<void> {
  await tx.$queryRaw`
    SELECT id FROM bookings WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
}

const TIME: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
};

/** A moment as people at the branch would say it. */
export const spoken = (instant: Date, timezone: string): string =>
  new Intl.DateTimeFormat('en-PH', { ...TIME, timeZone: timezone }).format(instant);
