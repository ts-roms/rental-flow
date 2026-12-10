import { Injectable } from '@nestjs/common';
import { expireBookingHolds } from '@rentflow/database';
import {
  WEEKDAYS,
  type AvailabilityInfo,
  type BlockInfo,
  type DaySlots,
  type TimelineEntry,
  type TimelineInfo,
  type TimelineRow,
} from '@rentflow/types';
import type {
  AvailabilityQuery,
  BlockInput,
  BlockQuery,
  SlotsQuery,
  TimelineQuery,
} from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import {
  branchScope,
  canUseBranch,
  invalid,
  notFound,
  requireBranch,
} from '../../catalog/application/catalog.support.js';
import { customerName } from '../../customers/application/customers.service.js';
import { hoursOf } from '../../organization/application/business.service.js';
import { loadPricedProduct } from '../../pricing/application/pricing.support.js';
import { loadEffectiveRules } from '../../pricing/application/rental-rules.service.js';
import { blockedWindow } from '../../pricing/domain/rental-rules.js';
import { clockMinutes, weekdayOf } from '../../pricing/domain/zoned-time.js';
import { daySlots, overlaps, type ScheduleWindow } from '../domain/availability.js';
import { measure, notAvailable } from './allocation.js';
import { placeOf } from './bookings.support.js';

/**
 * What is free and when. Everything here reads; the one exception is blocked
 * time, which takes an asset or resource out of booking without a booking.
 */
@Injectable()
export class AvailabilityService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
  ) {}

  /** How many units of a product are free at a branch for a period. */
  check(
    principal: Principal,
    query: AvailabilityQuery,
    now = new Date(),
  ): Promise<AvailabilityInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const branch = await requireBranch(tx, tenantId, principal, query.branchId);
      const product = await this.product(tx, tenantId, query.productId);
      await expireBookingHolds(tx, now, tenantId);
      const start = new Date(query.startsAt);
      const end = new Date(query.endsAt);
      const [rules, place] = await Promise.all([
        loadEffectiveRules(tx, tenantId, product.priced),
        placeOf(tx, tenantId, branch.id),
      ]);
      const blocked = blockedWindow(rules, start, end);
      const measured = await measure(tx, tenantId, {
        product,
        variantId: query.variantId ?? null,
        branchId: branch.id,
        start,
        end,
        from: blocked.from,
        until: blocked.until,
        timezone: place.timezone,
        excludeBookingId: query.excludeBookingId,
        lock: false,
      });
      return {
        product: { id: product.id, name: product.name, inventoryModel: product.inventoryModel },
        branch,
        startsAt: start.toISOString(),
        endsAt: end.toISOString(),
        blockedFrom: blocked.from.toISOString(),
        blockedUntil: blocked.until.toISOString(),
        total: measured.total,
        available: measured.available,
        requested: query.quantity,
        canBook: measured.available >= query.quantity,
        units: measured.units,
        scheduleIssues: measured.scheduleIssues,
      };
    });
  }

  /**
   * The bookable slots of one day for each resource of a product. A resource
   * with no opening times of its own follows the business hours, in slots of
   * the product's booking step.
   */
  slots(principal: Principal, query: SlotsQuery, now = new Date()): Promise<DaySlots> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const branch = await requireBranch(tx, tenantId, principal, query.branchId);
      const product = await this.product(tx, tenantId, query.productId);
      if (product.inventoryModel !== 'RESOURCE') {
        throw invalid('productId', 'Slots are for bookable resources such as courts and rooms');
      }
      await expireBookingHolds(tx, now, tenantId);
      const [rules, place, settings, resources] = await Promise.all([
        loadEffectiveRules(tx, tenantId, product.priced),
        placeOf(tx, tenantId, branch.id),
        tx.businessSettings.findUnique({ where: { tenantId }, select: { businessHours: true } }),
        tx.bookableResource.findMany({
          where: { tenantId, productId: product.id, branchId: branch.id, status: 'ACTIVE' },
          select: {
            id: true,
            name: true,
            schedules: {
              select: { dayOfWeek: true, opensMinute: true, closesMinute: true, slotMinutes: true },
            },
          },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
        }),
      ]);
      const weekday = weekdayOf(query.date);
      const hours = hoursOf(settings?.businessHours)[WEEKDAYS[weekday] ?? 'mon'];
      const fallback: Omit<ScheduleWindow, 'dayOfWeek'>[] = hours
        ? [
            {
              opensMinute: clockMinutes(hours.open),
              closesMinute: clockMinutes(hours.close),
              slotMinutes: Math.max(rules.durationStepMinutes, rules.minDurationMinutes),
            },
          ]
        : [];

      const perResource = resources.map((resource) => ({
        resource,
        slots: daySlots(
          resource.schedules.length > 0
            ? resource.schedules.filter((window) => window.dayOfWeek === weekday)
            : fallback,
          query.date,
          place.timezone,
        ),
      }));
      const all = perResource.flatMap((entry) => entry.slots);
      const taken =
        all.length === 0
          ? []
          : await tx.bookingAllocation.findMany({
              where: {
                tenantId,
                active: true,
                resourceId: { in: resources.map((resource) => resource.id) },
                // Widened by the buffers a booking of any slot would add.
                startsAt: {
                  lt: new Date(
                    Math.max(...all.map((slot) => slot.end)) +
                      (rules.cleaningMinutes + rules.returnBufferMinutes) * 60_000,
                  ),
                },
                endsAt: {
                  gt: new Date(
                    Math.min(...all.map((slot) => slot.start)) - rules.preparationMinutes * 60_000,
                  ),
                },
              },
              select: { resourceId: true, startsAt: true, endsAt: true },
            });
      return {
        date: query.date,
        timezone: place.timezone,
        resources: perResource.map(({ resource, slots }) => {
          const busy = taken
            .filter((row) => row.resourceId === resource.id)
            .map((row) => ({ start: row.startsAt.getTime(), end: row.endsAt.getTime() }));
          return {
            resource: { id: resource.id, name: resource.name },
            slots: slots.map((slot) => {
              const window = blockedWindow(rules, new Date(slot.start), new Date(slot.end));
              const span = { start: window.from.getTime(), end: window.until.getTime() };
              return {
                startsAt: new Date(slot.start).toISOString(),
                endsAt: new Date(slot.end).toISOString(),
                free: slot.start >= now.getTime() && !busy.some((other) => overlaps(span, other)),
              };
            }),
          };
        }),
      };
    });
  }

  /** Every asset, resource, and stock row of a branch with what occupies it in a window. */
  timeline(principal: Principal, query: TimelineQuery, now = new Date()): Promise<TimelineInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const branch = await requireBranch(tx, tenantId, principal, query.branchId);
      await expireBookingHolds(tx, now, tenantId);
      const from = new Date(query.from);
      const to = new Date(query.to);
      const ofProduct = query.productId ? { productId: query.productId } : {};
      const product = { select: { id: true, name: true } };
      const [place, assets, resources, balances] = await Promise.all([
        placeOf(tx, tenantId, branch.id),
        tx.asset.findMany({
          where: {
            tenantId,
            branchId: branch.id,
            operationalStatus: { not: 'RETIRED' },
            ...ofProduct,
          },
          select: { id: true, assetTag: true, product },
          orderBy: [{ product: { name: 'asc' } }, { assetTag: 'asc' }],
          take: 500,
        }),
        tx.bookableResource.findMany({
          where: { tenantId, branchId: branch.id, status: { not: 'INACTIVE' }, ...ofProduct },
          select: { id: true, name: true, product },
          orderBy: [{ product: { name: 'asc' } }, { name: 'asc' }],
          take: 500,
        }),
        tx.inventoryBalance.findMany({
          where: { tenantId, branchId: branch.id, ...ofProduct },
          select: {
            id: true,
            quantityTotal: true,
            quantityUnavailable: true,
            product,
            variant: { select: { name: true } },
          },
          orderBy: [{ product: { name: 'asc' } }, { id: 'asc' }],
          take: 500,
        }),
      ]);
      const allocations = await tx.bookingAllocation.findMany({
        where: {
          tenantId,
          active: true,
          startsAt: { lt: to },
          endsAt: { gt: from },
          OR: [
            { assetId: { in: assets.map((asset) => asset.id) } },
            { resourceId: { in: resources.map((resource) => resource.id) } },
            { balanceId: { in: balances.map((balance) => balance.id) } },
          ],
        },
        include: {
          item: {
            select: {
              booking: {
                select: {
                  id: true,
                  reference: true,
                  status: true,
                  customer: {
                    select: { type: true, firstName: true, lastName: true, companyName: true },
                  },
                },
              },
            },
          },
        },
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      });
      const entriesFor = (id: string): TimelineEntry[] =>
        allocations
          .filter((row) => (row.assetId ?? row.resourceId ?? row.balanceId) === id)
          .map((row) => ({
            allocationId: row.id,
            kind: row.kind,
            startsAt: row.startsAt.toISOString(),
            endsAt: row.endsAt.toISOString(),
            quantity: row.quantity,
            booking: row.item
              ? {
                  id: row.item.booking.id,
                  reference: row.item.booking.reference,
                  status: row.item.booking.status,
                  customerName: customerName(row.item.booking.customer),
                }
              : null,
            reason: row.reason,
          }));
      const rows: TimelineRow[] = [
        ...resources.map((resource) => ({
          id: resource.id,
          kind: 'RESOURCE' as const,
          label: resource.name,
          product: resource.product,
          capacity: 1,
          entries: entriesFor(resource.id),
        })),
        ...assets.map((asset) => ({
          id: asset.id,
          kind: 'ASSET' as const,
          label: asset.assetTag,
          product: asset.product,
          capacity: 1,
          entries: entriesFor(asset.id),
        })),
        ...balances.map((balance) => ({
          id: balance.id,
          kind: 'STOCK' as const,
          label: balance.variant
            ? `${balance.product.name} (${balance.variant.name})`
            : balance.product.name,
          product: balance.product,
          capacity: Math.max(0, balance.quantityTotal - balance.quantityUnavailable),
          entries: entriesFor(balance.id),
        })),
      ];
      return { from: from.toISOString(), to: to.toISOString(), timezone: place.timezone, rows };
    });
  }

  // --- Blocked time ------------------------------------------------------------------

  listBlocks(principal: Principal, query: BlockQuery, now = new Date()): Promise<BlockInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const scope = {
        AND: [branchScope(principal), query.branchId ? { branchId: query.branchId } : {}],
      };
      const rows = await tx.bookingAllocation.findMany({
        where: {
          tenantId,
          kind: 'BLOCK',
          active: true,
          endsAt: { gt: query.after ? new Date(query.after) : now },
          OR: [{ asset: scope }, { resource: scope }],
        },
        include: blockInclude,
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        take: 500,
      });
      return rows.map(toBlock);
    });
  }

  /** Takes an asset or resource out of booking for a time: repairs, a private event. */
  createBlock(principal: Principal, input: BlockInput, now = new Date()): Promise<BlockInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const target = await this.blockTarget(tx, tenantId, principal, input);
      await expireBookingHolds(tx, now, tenantId);
      const startsAt = new Date(input.startsAt);
      const endsAt = new Date(input.endsAt);
      // Lock the unit so a booking cannot slip in between the check and the insert.
      if (input.assetId) {
        await tx.$queryRaw`SELECT id FROM assets WHERE tenant_id = ${tenantId}::uuid AND id = ${input.assetId}::uuid FOR UPDATE`;
      } else {
        await tx.$queryRaw`SELECT id FROM bookable_resources WHERE tenant_id = ${tenantId}::uuid AND id = ${input.resourceId}::uuid FOR UPDATE`;
      }
      const clash = await tx.bookingAllocation.count({
        where: {
          tenantId,
          active: true,
          ...target,
          startsAt: { lt: endsAt },
          endsAt: { gt: startsAt },
        },
      });
      if (clash > 0) {
        throw notAvailable(
          `${clash === 1 ? 'A booking or block already takes' : `${clash} bookings or blocks already take`} part of this time. Move or cancel ${clash === 1 ? 'it' : 'them'} first.`,
        );
      }
      const row = await tx.bookingAllocation.create({
        data: {
          tenantId,
          kind: 'BLOCK',
          ...target,
          startsAt,
          endsAt,
          reason: input.reason,
          createdById: principal.userId,
        },
        include: blockInclude,
      });
      await this.audit.record(tx, {
        action: 'availability.block_created',
        entityType: 'booking_allocation',
        entityId: row.id,
        metadata: {
          ...target,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          reason: input.reason,
        },
      });
      return toBlock(row);
    });
  }

  removeBlock(principal: Principal, id: string, now = new Date()): Promise<void> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const row = await tx.bookingAllocation.findFirst({
        where: { tenantId, id, kind: 'BLOCK', active: true },
        include: blockInclude,
      });
      const branchId = row?.asset?.branch.id ?? row?.resource?.branch.id;
      if (!row || !branchId || !canUseBranch(principal, branchId)) throw notFound('block');
      await tx.bookingAllocation.updateMany({
        where: { tenantId, id },
        data: { active: false, releasedAt: now },
      });
      await this.audit.record(tx, {
        action: 'availability.block_removed',
        entityType: 'booking_allocation',
        entityId: id,
        metadata: { reason: row.reason },
      });
    });
  }

  // --- Internals ---------------------------------------------------------------------

  private async product(tx: TenantTx, tenantId: string, productId: string) {
    const [priced, row] = await Promise.all([
      loadPricedProduct(tx, tenantId, productId),
      tx.rentalProduct.findFirst({
        where: { tenantId, id: productId },
        select: { inventoryModel: true },
      }),
    ]);
    if (!priced || !row) throw invalid('productId', 'That product was not found');
    return { id: priced.id, name: priced.name, inventoryModel: row.inventoryModel, priced };
  }

  private async blockTarget(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    input: BlockInput,
  ): Promise<{ assetId: string } | { resourceId: string }> {
    if (input.assetId) {
      const asset = await tx.asset.findFirst({
        where: { tenantId, id: input.assetId, ...branchScope(principal) },
        select: { id: true },
      });
      if (!asset) throw invalid('assetId', 'That asset was not found');
      return { assetId: asset.id };
    }
    const resource = await tx.bookableResource.findFirst({
      where: { tenantId, id: input.resourceId ?? '', ...branchScope(principal) },
      select: { id: true },
    });
    if (!resource) throw invalid('resourceId', 'That resource was not found');
    return { resourceId: resource.id };
  }
}

const branch = { select: { id: true, name: true } } as const;
const blockInclude = {
  asset: { select: { id: true, assetTag: true, branch } },
  resource: { select: { id: true, name: true, branch } },
} as const;

function toBlock(row: {
  id: string;
  startsAt: Date;
  endsAt: Date;
  reason: string;
  createdAt: Date;
  asset: { id: string; assetTag: string; branch: { id: string; name: string } } | null;
  resource: { id: string; name: string; branch: { id: string; name: string } } | null;
}): BlockInfo {
  const target = row.asset
    ? { kind: 'ASSET' as const, id: row.asset.id, label: row.asset.assetTag }
    : { kind: 'RESOURCE' as const, id: row.resource?.id ?? '', label: row.resource?.name ?? '' };
  return {
    id: row.id,
    target,
    branch: row.asset?.branch ?? row.resource?.branch ?? { id: '', name: '' },
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    reason: row.reason,
    createdAt: row.createdAt.toISOString(),
  };
}
