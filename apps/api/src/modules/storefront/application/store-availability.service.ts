import { Injectable } from '@nestjs/common';
import { expireBookingHolds } from '@rentflow/database';
import {
  PricingErrorCodes,
  WEEKDAYS,
  type QuoteInfo,
  type StoreAvailability,
  type StoreCalendar,
  type StoreDayAvailability,
  type StoreDaySlots,
  type StoreQuote,
} from '@rentflow/types';
import type {
  StoreAvailabilityQuery,
  StoreCalendarQuery,
  StoreQuoteInput,
  StoreSlotsQuery,
} from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import { measure } from '../../bookings/application/allocation.js';
import { AvailabilityService } from '../../bookings/application/availability.service.js';
import { placeOf } from '../../bookings/application/bookings.support.js';
import { daySlots, overlaps, type ScheduleWindow } from '../../bookings/domain/availability.js';
import { invalid } from '../../catalog/application/catalog.support.js';
import { hoursOf } from '../../organization/application/business.service.js';
import {
  appliesToProduct,
  dateOnly,
  loadPricedProduct,
  toDateColumn,
} from '../../pricing/application/pricing.support.js';
import { QuoteService } from '../../pricing/application/quote.service.js';
import { loadEffectiveRules } from '../../pricing/application/rental-rules.service.js';
import { blockedWindow } from '../../pricing/domain/rental-rules.js';
import {
  addLocalDays,
  clockMinutes,
  fromLocal,
  toLocal,
  weekdayOf,
} from '../../pricing/domain/zoned-time.js';
import { capAvailable, datesOfMonth, dayStatus } from '../domain/storefront.js';
import { StoreAccess, type Store } from './store-access.service.js';

const DAY_MS = 86_400_000;

export const toStoreQuote = (quote: QuoteInfo): StoreQuote => ({
  product: quote.product,
  variant: quote.variant,
  branch: quote.branch,
  start: quote.start,
  end: quote.end,
  timezone: quote.timezone,
  breakdown: quote.breakdown,
  issues: quote.issues.map((issue) => ({ code: issue.code, message: issue.message })),
  discountCodeMessage: quote.discountCodeMessage,
});

/**
 * What is free and what it costs, for a visitor. The answers come from the
 * same services staff use, so the site can never promise what a booking
 * would refuse. Only what a visitor needs leaves here: whether a request
 * fits, not which units or how much stock.
 */
@Injectable()
export class StoreAvailabilityService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: StoreAccess,
    private readonly staffAvailability: AvailabilityService,
    private readonly quotes: QuoteService,
  ) {}

  async availability(store: Store, query: StoreAvailabilityQuery): Promise<StoreAvailability> {
    await this.requireVisible(store, query.productId);
    const reasons: string[] = [];
    const checked = await this.access.run(store, null, (actor) =>
      this.staffAvailability.check(actor, query),
    );
    reasons.push(...checked.scheduleIssues);
    if (checked.available < query.quantity) {
      reasons.push(
        checked.available === 0
          ? 'Nothing is free for this period.'
          : `Only ${checked.available} free for this period.`,
      );
    }
    // The rental rules and the price decide too: lead time, opening hours,
    // blackout dates, and whether there is a rate at all.
    try {
      const quote = await this.quote(store, {
        productId: query.productId,
        variantId: query.variantId ?? null,
        branchId: query.branchId,
        startsAt: query.startsAt,
        endsAt: query.endsAt,
        quantity: query.quantity,
        addOns: [],
        discountCode: null,
      });
      reasons.push(...quote.issues.map((issue) => issue.message));
    } catch (error) {
      if (error instanceof AppException && error.code === PricingErrorCodes.NO_RATE) {
        reasons.push('This cannot be booked online yet. Contact the business.');
      } else {
        throw error;
      }
    }
    return {
      productId: query.productId,
      branchId: query.branchId,
      startsAt: checked.startsAt,
      endsAt: checked.endsAt,
      requested: query.quantity,
      canBook: reasons.length === 0,
      available: capAvailable(checked.available, query.quantity),
      reasons: [...new Set(reasons)],
    };
  }

  /**
   * Prices a rental. `customerTag` is the signed-in customer's group, read
   * from their record by the caller; a visitor has none.
   */
  async quote(
    store: Store,
    input: StoreQuoteInput,
    customer: { userId: string; groupTag: string | null } | null = null,
  ): Promise<StoreQuote> {
    await this.requireVisible(store, input.productId);
    const quote = await this.access.run(store, customer?.userId ?? null, (actor) =>
      this.quotes.quote(actor, {
        productId: input.productId,
        variantId: input.variantId,
        branchId: input.branchId,
        start: input.startsAt,
        end: input.endsAt,
        quantity: input.quantity,
        addOns: input.addOns,
        discountCode: input.discountCode,
        customerTag: customer?.groupTag ?? null,
      }),
    );
    return toStoreQuote(quote);
  }

  /** The bookable slots of one day for a court, room or other bookable resource. */
  async slots(store: Store, query: StoreSlotsQuery, now = new Date()): Promise<StoreDaySlots> {
    await this.requireVisible(store, query.productId);
    const [day, closedReason] = await Promise.all([
      this.access.run(store, null, (actor) => this.staffAvailability.slots(actor, query, now)),
      this.tenantDb.runAs(store.id, (tx, tenantId) => this.closedReason(tx, tenantId, query)),
    ]);
    const merged = new Map<string, { startsAt: string; endsAt: string; free: number }>();
    for (const { slots } of day.resources) {
      for (const slot of slots) {
        const key = `${slot.startsAt}|${slot.endsAt}`;
        const entry = merged.get(key) ?? { startsAt: slot.startsAt, endsAt: slot.endsAt, free: 0 };
        if (slot.free) entry.free += 1;
        merged.set(key, entry);
      }
    }
    const slots = closedReason
      ? []
      : [...merged.values()].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const first = slots[0];
    return {
      productId: query.productId,
      branchId: query.branchId,
      date: day.date,
      timezone: day.timezone,
      closedReason:
        closedReason ?? (slots.length === 0 ? 'Nothing can be booked on this day.' : null),
      slotMinutes: first
        ? Math.round((Date.parse(first.endsAt) - Date.parse(first.startsAt)) / 60_000)
        : 0,
      slots,
    };
  }

  /** One month, day by day: free, nearly full, full, or closed. */
  calendar(store: Store, query: StoreCalendarQuery, now = new Date()): Promise<StoreCalendar> {
    return this.tenantDb.runAs(
      store.id,
      async (tx, tenantId) => {
        const product = await this.visibleProduct(tx, tenantId, query.productId);
        const branch = await tx.branch.findFirst({
          where: { tenantId, id: query.branchId, status: 'ACTIVE' },
          select: { id: true },
        });
        if (!branch) throw invalid('branchId', 'Choose one of the branches listed');
        await expireBookingHolds(tx, now, tenantId);
        const dates = datesOfMonth(query.month);
        const [firstDate, lastDate] = [dates[0] ?? '', dates[dates.length - 1] ?? ''];
        const [rules, place, settings, blackouts, holidayRows] = await Promise.all([
          loadEffectiveRules(tx, tenantId, product.priced),
          placeOf(tx, tenantId, branch.id),
          tx.businessSettings.findUnique({ where: { tenantId }, select: { businessHours: true } }),
          tx.blackoutDate.findMany({
            where: {
              tenantId,
              startDate: { lte: toDateColumn(lastDate) },
              endDate: { gte: toDateColumn(firstDate) },
              AND: [
                appliesToProduct(product.priced),
                { OR: [{ branchId: null }, { branchId: branch.id }] },
              ],
            },
            select: { startDate: true, endDate: true },
          }),
          tx.holiday.findMany({
            where: {
              tenantId,
              date: { gte: toDateColumn(firstDate), lte: toDateColumn(lastDate) },
              OR: [{ branchId: null }, { branchId: branch.id }],
            },
            select: { date: true },
          }),
        ]);
        const holidays = new Set(holidayRows.map((row) => dateOnly(row.date)));
        const hours = hoursOf(settings?.businessHours);
        const today = toLocal(now, place.timezone).date;
        const lastBookable =
          rules.maxAdvanceDays === null ? null : addLocalDays(today, rules.maxAdvanceDays);
        const blackedOut = (date: string) =>
          blackouts.some((row) => dateOnly(row.startDate) <= date && date <= dateOnly(row.endDate));
        const openOn = (date: string) => hours[WEEKDAYS[weekdayOf(date)] ?? 'mon'];
        const shut = (date: string) =>
          blackedOut(date) ||
          (lastBookable !== null && date > lastBookable) ||
          // The booking rules refuse a holiday exactly when they keep to opening hours.
          (rules.withinBusinessHours && (holidays.has(date) || openOn(date) === null));

        const days: StoreDayAvailability[] = [];
        if (product.inventoryModel === 'RESOURCE') {
          const resources = await tx.bookableResource.findMany({
            where: { tenantId, productId: product.id, branchId: branch.id, status: 'ACTIVE' },
            select: {
              id: true,
              schedules: {
                select: {
                  dayOfWeek: true,
                  opensMinute: true,
                  closesMinute: true,
                  slotMinutes: true,
                },
              },
            },
          });
          const monthStart = fromLocal(firstDate, 0, place.timezone);
          const monthEnd = fromLocal(addLocalDays(lastDate, 1), 0, place.timezone);
          const taken = await tx.bookingAllocation.findMany({
            where: {
              tenantId,
              active: true,
              resourceId: { in: resources.map((resource) => resource.id) },
              startsAt: { lt: new Date(monthEnd + DAY_MS) },
              endsAt: { gt: new Date(monthStart - DAY_MS) },
            },
            select: { resourceId: true, startsAt: true, endsAt: true },
          });
          for (const date of dates) {
            const weekday = weekdayOf(date);
            const open = openOn(date);
            const fallback: Omit<ScheduleWindow, 'dayOfWeek'>[] = open
              ? [
                  {
                    opensMinute: clockMinutes(open.open),
                    closesMinute: clockMinutes(open.close),
                    slotMinutes: Math.max(rules.durationStepMinutes, rules.minDurationMinutes),
                  },
                ]
              : [];
            let total = 0;
            let free = 0;
            for (const resource of resources) {
              const busy = taken
                .filter((row) => row.resourceId === resource.id)
                .map((row) => ({ start: row.startsAt.getTime(), end: row.endsAt.getTime() }));
              const slots = daySlots(
                resource.schedules.length > 0
                  ? resource.schedules.filter((window) => window.dayOfWeek === weekday)
                  : fallback,
                date,
                place.timezone,
              );
              for (const slot of slots) {
                if (slot.start < now.getTime()) continue;
                total += 1;
                const window = blockedWindow(rules, new Date(slot.start), new Date(slot.end));
                const span = { start: window.from.getTime(), end: window.until.getTime() };
                if (!busy.some((other) => overlaps(span, other))) free += 1;
              }
            }
            const past = date < today;
            days.push({
              date,
              status: dayStatus({
                past,
                // A day with no slots left is closed, not full: nothing was ever on offer.
                closed: shut(date) || (!past && total === 0),
                total,
                available: free,
              }),
            });
          }
        } else {
          for (const date of dates) {
            const past = date < today;
            const closed = shut(date);
            if (past || closed) {
              days.push({ date, status: dayStatus({ past, closed, total: 0, available: 0 }) });
              continue;
            }
            const start = new Date(Math.max(fromLocal(date, 0, place.timezone), now.getTime()));
            const end = new Date(fromLocal(addLocalDays(date, 1), 0, place.timezone));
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
              lock: false,
              ignoreSchedule: true,
            });
            days.push({
              date,
              status: dayStatus({
                past,
                closed,
                total: measured.total,
                available: measured.available,
              }),
            });
          }
        }
        return {
          productId: product.id,
          branchId: branch.id,
          timezone: place.timezone,
          month: query.month,
          days,
        };
      },
      { timeoutMs: 20_000 },
    );
  }

  // --- Internals ---------------------------------------------------------------------

  private async requireVisible(store: Store, productId: string): Promise<void> {
    await this.tenantDb.runAs(store.id, (tx, tenantId) =>
      this.visibleProduct(tx, tenantId, productId),
    );
  }

  /** A product a visitor may ask about: active, in an active category. */
  private async visibleProduct(tx: TenantTx, tenantId: string, productId: string) {
    const [priced, row] = await Promise.all([
      loadPricedProduct(tx, tenantId, productId),
      tx.rentalProduct.findFirst({
        where: { tenantId, id: productId, status: 'ACTIVE', category: { status: 'ACTIVE' } },
        select: { inventoryModel: true },
      }),
    ]);
    if (!priced || !row) throw invalid('productId', 'That product was not found');
    return { id: priced.id, name: priced.name, inventoryModel: row.inventoryModel, priced };
  }

  /** Why a whole day is shut for a product, or null when it is not. */
  private async closedReason(
    tx: TenantTx,
    tenantId: string,
    query: StoreSlotsQuery,
  ): Promise<string | null> {
    const priced = await loadPricedProduct(tx, tenantId, query.productId);
    if (!priced) return null;
    const blackout = await tx.blackoutDate.findFirst({
      where: {
        tenantId,
        startDate: { lte: toDateColumn(query.date) },
        endDate: { gte: toDateColumn(query.date) },
        AND: [appliesToProduct(priced), { OR: [{ branchId: null }, { branchId: query.branchId }] }],
      },
      select: { id: true },
    });
    // The reason staff wrote down is for staff; a visitor is told only that it is shut.
    if (blackout) return 'Not available on this day.';
    const rules = await loadEffectiveRules(tx, tenantId, priced);
    if (!rules.withinBusinessHours) return null;
    const holiday = await tx.holiday.findFirst({
      where: {
        tenantId,
        date: toDateColumn(query.date),
        OR: [{ branchId: null }, { branchId: query.branchId }],
      },
      select: { id: true },
    });
    return holiday ? 'The business is closed on this day.' : null;
  }
}
