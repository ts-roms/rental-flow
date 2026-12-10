import { randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Decimal, ZERO, expireBookingHolds, type Prisma } from '@rentflow/database';
import {
  BookingErrorCodes,
  type ApiErrorDetail,
  type BookingChannel,
  type BookingDetail,
  type BookingStatus,
  type BookingSummary,
  type InventoryModel,
  type PaginationMeta,
  type PricingSnapshot,
  type QuoteInfo,
} from '@rentflow/types';
import {
  totalPages,
  type BookingCreateInput,
  type BookingQuery,
  type BookingRescheduleInput,
} from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import {
  asJson,
  branchScope,
  conflict,
  invalid,
  notFound,
  requireBranch,
  requireVariant,
} from '../../catalog/application/catalog.support.js';
import { customerName } from '../../customers/application/customers.service.js';
import { EntitlementsService } from '../../entitlements/entitlements.service.js';
import { userNames } from '../../inventory/application/inventory.support.js';
import { QuoteService } from '../../pricing/application/quote.service.js';
import { bookingReference, shiftLocalDays } from '../domain/availability.js';
import {
  actionsFor,
  canReschedule,
  canTransition,
  releasesUnits,
} from '../domain/booking-state.js';
import { allocate, isOverlapViolation, notAvailable } from './allocation.js';
import {
  forbidden,
  itemInclude,
  lockBooking,
  placeOf,
  spoken,
  summaryInclude,
  tenantTimezone,
  toItem,
  toSummary,
} from './bookings.support.js';
import { Notifier } from '../../notifications/application/notifier.service.js';

const wrongStatus = (message: string) =>
  new AppException(409, BookingErrorCodes.INVALID_STATUS, message);

interface BookableCustomer {
  id: string;
  groupTag: string | null;
}

interface PricedItem {
  input: BookingCreateInput['items'][number];
  /** Position in the request, for error paths. */
  index: number;
  product: { id: string; name: string; inventoryModel: InventoryModel };
  quote: QuoteInfo;
}

const snapshotOf = (quote: QuoteInfo, now: Date): PricingSnapshot => ({
  version: 1,
  quotedAt: now.toISOString(),
  quote,
});

const sum = (quotes: readonly QuoteInfo[], pick: (quote: QuoteInfo) => string): Decimal =>
  quotes.reduce((total, quote) => total.plus(new Decimal(pick(quote))), ZERO);

const totalsOf = (quotes: readonly QuoteInfo[]) => ({
  rentalCharges: sum(quotes, (quote) => quote.breakdown.chargesTotal),
  depositAmount: sum(quotes, (quote) => quote.breakdown.deposit),
  totalAmount: sum(quotes, (quote) => quote.breakdown.totalPayable),
});

const itemAmounts = (quote: QuoteInfo) => ({
  rentalCharges: new Decimal(quote.breakdown.chargesTotal),
  depositAmount: new Decimal(quote.breakdown.deposit),
  totalAmount: new Decimal(quote.breakdown.totalPayable),
});

/**
 * A booking to make. Staff requests are limited to the staff channels by
 * their schema; the public site books through here as ONLINE.
 */
export type BookingRequest = Omit<BookingCreateInput, 'channel'> & { channel: BookingChannel };

/**
 * Bookings from creation to the point the rental desk takes over.
 *
 * Everything that changes availability happens in one transaction: the
 * booking, its items, their prices, and the units set aside either all exist
 * or none do.
 */
@Injectable()
export class BookingsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly quotes: QuoteService,
    private readonly entitlements: EntitlementsService,
    private readonly notifier: Notifier,
  ) {}

  // --- Reading ---------------------------------------------------------------------

  list(
    principal: Principal,
    query: BookingQuery,
    now = new Date(),
  ): Promise<{ items: BookingSummary[]; pagination: PaginationMeta }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      await expireBookingHolds(tx, now, tenantId);
      const q = query.q;
      const contains = (value: string) => ({ contains: value, mode: 'insensitive' as const });
      const where: Prisma.BookingWhereInput = {
        tenantId,
        AND: [branchScope(principal), query.branchId ? { branchId: query.branchId } : {}],
        ...(query.status ? { status: query.status } : {}),
        ...(query.customerId ? { customerId: query.customerId } : {}),
        ...(query.productId ? { items: { some: { productId: query.productId } } } : {}),
        ...(query.from && query.to
          ? { startsAt: { lt: new Date(query.to) }, endsAt: { gt: new Date(query.from) } }
          : {}),
        ...(q
          ? {
              OR: [
                { reference: contains(q) },
                { customer: { firstName: contains(q) } },
                { customer: { lastName: contains(q) } },
                { customer: { companyName: contains(q) } },
                { customer: { phone: contains(q) } },
              ],
            }
          : {}),
      };
      // A window is a calendar: oldest first. Otherwise the newest bookings lead.
      const orderBy: Prisma.BookingOrderByWithRelationInput[] = query.from
        ? [{ startsAt: 'asc' }, { id: 'asc' }]
        : [{ createdAt: 'desc' }, { id: 'desc' }];
      const [total, rows, timezone] = await Promise.all([
        tx.booking.count({ where }),
        tx.booking.findMany({
          where,
          include: summaryInclude,
          orderBy,
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        tenantTimezone(tx, tenantId),
      ]);
      return {
        items: rows.map((row) => toSummary(row, timezone)),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: totalPages(total, query.pageSize),
        },
      };
    });
  }

  get(principal: Principal, id: string, now = new Date()): Promise<BookingDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      await expireBookingHolds(tx, now, tenantId);
      return this.detail(tx, tenantId, principal, id);
    });
  }

  // --- Creating --------------------------------------------------------------------

  /**
   * Creates a booking, or every booking of a repeating series. A series is all
   * or nothing: if one occurrence cannot be booked, none are.
   */
  create(principal: Principal, input: BookingRequest, now = new Date()): Promise<BookingDetail> {
    const allowed = principal.permissions.has('bookings.manage');
    if (input.status === 'CONFIRMED' && !allowed) {
      throw forbidden('Your role can request bookings but not confirm them.');
    }
    if (input.overrideRules && !allowed) {
      throw forbidden('Your role cannot book outside the rental rules.');
    }
    return this.guarded(
      this.tenantDb.run(
        async (tx, tenantId) => {
          const branch = await requireBranch(tx, tenantId, principal, input.branchId);
          const customer = await this.bookableCustomer(tx, tenantId, input.customerId);
          const place = await placeOf(tx, tenantId, branch.id);
          const count = input.repeat?.count ?? 1;
          await this.entitlements.assertCanAddBookings(tx, tenantId, count);
          await expireBookingHolds(tx, now, tenantId);

          const recurrenceId = input.repeat ? randomUUID() : null;
          const stepDays = input.repeat?.every === 'WEEK' ? 7 : 1;
          const ids: string[] = [];
          for (let occurrence = 0; occurrence < count; occurrence += 1) {
            const start = shiftLocalDays(
              new Date(input.startsAt),
              occurrence * stepDays,
              place.timezone,
            );
            const end = shiftLocalDays(
              new Date(input.endsAt),
              occurrence * stepDays,
              place.timezone,
            );
            try {
              ids.push(
                await this.createOne(tx, tenantId, principal, input, {
                  customer,
                  start,
                  end,
                  recurrenceId,
                  now,
                }),
              );
            } catch (error) {
              if (count > 1 && error instanceof AppException) {
                // Say which occurrence stood in the way.
                throw new AppException(
                  error.status,
                  error.code,
                  `Booking ${occurrence + 1} of ${count}, on ${spoken(start, place.timezone)}: ${error.message}`,
                  error.details,
                );
              }
              throw error;
            }
          }
          const first = ids[0];
          if (!first) throw new Error('No booking was created');
          return this.detail(tx, tenantId, principal, first);
        },
        { timeoutMs: 30_000 },
      ),
    );
  }

  private async createOne(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    input: BookingRequest,
    context: {
      customer: BookableCustomer;
      start: Date;
      end: Date;
      recurrenceId: string | null;
      now: Date;
    },
  ): Promise<string> {
    const { customer, start, end, now } = context;
    const priced = await this.price(tx, tenantId, principal, {
      branchId: input.branchId,
      items: input.items,
      start,
      end,
      customerTag: customer.groupTag,
      discountCode: input.discountCode,
      heldDiscountId: null,
      overrideRules: input.overrideRules,
      now,
    });
    const quotes = priced.items.map((item) => item.quote);
    const currency = quotes[0]?.breakdown.currency ?? 'PHP';

    const booking = await tx.booking.create({
      data: {
        tenantId,
        reference: await this.freeReference(tx, tenantId),
        customerId: customer.id,
        branchId: input.branchId,
        channel: input.channel,
        status: input.status,
        startsAt: start,
        endsAt: end,
        currency,
        ...totalsOf(quotes),
        discountId: priced.discountId,
        discountCode: priced.discountId ? input.discountCode : null,
        holdExpiresAt:
          input.status === 'PENDING' && input.holdMinutes !== null
            ? new Date(now.getTime() + input.holdMinutes * 60_000)
            : null,
        recurrenceId: context.recurrenceId,
        customerNote: input.customerNote,
        createdById: principal.userId,
        confirmedAt: input.status === 'CONFIRMED' ? now : null,
      },
      select: { id: true, reference: true },
    });

    // Units are taken in a fixed order, so two bookings of the same products
    // can never each hold what the other is waiting for.
    const ordered = [...priced.items].sort((a, b) => a.product.id.localeCompare(b.product.id));
    for (const item of ordered) {
      const row = await tx.bookingItem.create({
        data: {
          tenantId,
          bookingId: booking.id,
          productId: item.product.id,
          variantId: item.input.variantId,
          quantity: item.input.quantity,
          startsAt: start,
          endsAt: end,
          ...itemAmounts(item.quote),
          pricingSnapshot: asJson(snapshotOf(item.quote, now)),
        },
        select: { id: true },
      });
      await allocate(tx, tenantId, {
        itemId: row.id,
        product: item.product,
        variantId: item.input.variantId,
        branchId: input.branchId,
        start,
        end,
        from: new Date(item.quote.blockedFrom),
        until: new Date(item.quote.blockedUntil),
        timezone: item.quote.timezone,
        quantity: item.input.quantity,
        unitIds: item.input.unitIds,
        actorId: principal.userId,
        path: `items.${item.index}`,
        ignoreSchedule: input.overrideRules,
      });
    }

    await tx.bookingStatusHistory.create({
      data: {
        tenantId,
        bookingId: booking.id,
        fromStatus: null,
        toStatus: input.status,
        actorId: principal.userId,
        reason: input.overrideRules ? 'Booked outside the rental rules' : '',
      },
    });
    if (input.status === 'CONFIRMED') await this.countDiscount(tx, tenantId, booking.id);
    await this.audit.record(tx, {
      action: 'booking.created',
      entityType: 'booking',
      entityId: booking.id,
      metadata: {
        reference: booking.reference,
        status: input.status,
        channel: input.channel,
        overrideRules: input.overrideRules,
      },
    });
    await this.notifier.booking(
      tx,
      tenantId,
      booking.id,
      input.status === 'CONFIRMED' ? 'booking.confirmed' : 'booking.received',
    );
    // Staff hear about bookings they did not make themselves.
    if (input.channel === 'ONLINE') {
      await this.notifier.booking(tx, tenantId, booking.id, 'booking.new');
    }
    return booking.id;
  }

  // --- Deciding --------------------------------------------------------------------

  confirm(principal: Principal, id: string, reason: string): Promise<BookingDetail> {
    return this.transition(principal, id, 'CONFIRMED', reason);
  }

  reject(principal: Principal, id: string, reason: string): Promise<BookingDetail> {
    return this.transition(principal, id, 'REJECTED', reason);
  }

  cancel(principal: Principal, id: string, reason: string): Promise<BookingDetail> {
    return this.transition(principal, id, 'CANCELLED', reason);
  }

  noShow(principal: Principal, id: string, reason: string): Promise<BookingDetail> {
    return this.transition(principal, id, 'NO_SHOW', reason);
  }

  private transition(
    principal: Principal,
    id: string,
    to: BookingStatus,
    reason: string,
    now = new Date(),
  ): Promise<BookingDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      await lockBooking(tx, tenantId, id);
      // A hold that has run out is expired first, so it cannot be confirmed late.
      await expireBookingHolds(tx, now, tenantId);
      const booking = await tx.booking.findFirst({
        where: { tenantId, id, ...branchScope(principal) },
        select: { id: true, status: true, reference: true, startsAt: true },
      });
      if (!booking) throw notFound('booking');
      if (!canTransition(booking.status, to)) {
        throw wrongStatus(
          `This booking is ${booking.status.toLowerCase().replace('_', ' ')} and cannot be changed this way.`,
        );
      }
      if (to === 'NO_SHOW' && now < booking.startsAt) {
        throw wrongStatus('A booking can be marked as a no-show only after its start time.');
      }
      const closing = releasesUnits(to);
      await tx.booking.updateMany({
        where: { tenantId, id },
        data: {
          status: to,
          ...(to === 'CONFIRMED' ? { confirmedAt: now, holdExpiresAt: null } : {}),
          ...(closing ? { closedAt: now, holdExpiresAt: null } : {}),
          ...(to === 'CANCELLED' || to === 'REJECTED' ? { cancellationReason: reason } : {}),
        },
      });
      if (closing) await this.release(tx, tenantId, id, now);
      if (to === 'CONFIRMED') await this.countDiscount(tx, tenantId, id);
      await tx.bookingStatusHistory.create({
        data: {
          tenantId,
          bookingId: id,
          fromStatus: booking.status,
          toStatus: to,
          actorId: principal.userId,
          reason,
        },
      });
      await this.audit.record(tx, {
        action: `booking.${to.toLowerCase()}`,
        entityType: 'booking',
        entityId: id,
        metadata: { reference: booking.reference, from: booking.status, reason },
      });
      if (to === 'CONFIRMED') {
        await this.notifier.booking(tx, tenantId, id, 'booking.confirmed');
      } else if (to === 'CANCELLED' || to === 'REJECTED') {
        await this.notifier.booking(tx, tenantId, id, 'booking.cancelled', {
          reason: reason || 'No reason was given',
        });
      }
      return this.detail(tx, tenantId, principal, id);
    });
  }

  // --- Rescheduling ------------------------------------------------------------------

  /**
   * Moves a booking to another period. It is priced again at today's prices and
   * its units are taken again, keeping the same ones where they are free. If the
   * new period cannot be booked, nothing changes.
   */
  reschedule(
    principal: Principal,
    id: string,
    input: BookingRescheduleInput,
    now = new Date(),
  ): Promise<BookingDetail> {
    return this.guarded(
      this.tenantDb.run(
        async (tx, tenantId) => {
          await lockBooking(tx, tenantId, id);
          await expireBookingHolds(tx, now, tenantId);
          const booking = await tx.booking.findFirst({
            where: { tenantId, id, ...branchScope(principal) },
            include: {
              customer: { select: { id: true, groupTag: true } },
              items: {
                include: {
                  product: { select: { id: true, name: true, inventoryModel: true } },
                  allocations: { where: { active: true } },
                },
              },
            },
          });
          if (!booking) throw notFound('booking');
          if (!canReschedule(booking.status)) {
            throw wrongStatus('Only a pending or confirmed booking can be moved.');
          }
          await requireBranch(tx, tenantId, principal, booking.branchId);
          const start = new Date(input.startsAt);
          const end = new Date(input.endsAt);
          const place = await placeOf(tx, tenantId, booking.branchId);

          const priced = await this.price(tx, tenantId, principal, {
            branchId: booking.branchId,
            items: booking.items.map((item) => ({
              productId: item.productId,
              variantId: item.variantId,
              quantity: item.quantity,
              unitIds: [],
              addOns: addOnsOf(item.pricingSnapshot),
            })),
            start,
            end,
            customerTag: booking.customer.groupTag,
            discountCode: booking.discountCode,
            heldDiscountId: booking.discountId,
            overrideRules: input.overrideRules,
            now,
          });

          await this.release(tx, tenantId, id, now);
          const ordered = [...priced.items].sort((a, b) =>
            a.product.id.localeCompare(b.product.id),
          );
          for (const item of ordered) {
            const row = booking.items[item.index];
            if (!row) throw new Error('Booking item went missing');
            await tx.bookingItem.updateMany({
              where: { tenantId, id: row.id },
              data: {
                startsAt: start,
                endsAt: end,
                ...itemAmounts(item.quote),
                pricingSnapshot: asJson(snapshotOf(item.quote, now)),
              },
            });
            await allocate(tx, tenantId, {
              itemId: row.id,
              product: item.product,
              variantId: row.variantId,
              branchId: booking.branchId,
              start,
              end,
              from: new Date(item.quote.blockedFrom),
              until: new Date(item.quote.blockedUntil),
              timezone: item.quote.timezone,
              quantity: row.quantity,
              unitIds: [],
              preferredUnitIds: row.allocations
                .map((allocation) => allocation.assetId ?? allocation.resourceId)
                .filter((unit): unit is string => unit !== null),
              actorId: principal.userId,
              path: `items.${item.index}`,
              ignoreSchedule: input.overrideRules,
            });
          }
          await tx.booking.updateMany({
            where: { tenantId, id },
            data: {
              startsAt: start,
              endsAt: end,
              ...totalsOf(priced.items.map((item) => item.quote)),
            },
          });
          const moved = `Moved from ${spoken(booking.startsAt, place.timezone)} – ${spoken(booking.endsAt, place.timezone)} to ${spoken(start, place.timezone)} – ${spoken(end, place.timezone)}.`;
          await tx.bookingStatusHistory.create({
            data: {
              tenantId,
              bookingId: id,
              fromStatus: booking.status,
              toStatus: booking.status,
              actorId: principal.userId,
              reason: input.reason ? `${moved} ${input.reason}` : moved,
            },
          });
          await this.audit.record(tx, {
            action: 'booking.rescheduled',
            entityType: 'booking',
            entityId: id,
            metadata: {
              reference: booking.reference,
              from: [booking.startsAt.toISOString(), booking.endsAt.toISOString()],
              to: [input.startsAt, input.endsAt],
              overrideRules: input.overrideRules,
            },
          });
          return this.detail(tx, tenantId, principal, id);
        },
        { timeoutMs: 15_000 },
      ),
    );
  }

  // --- Notes -------------------------------------------------------------------------

  addNote(principal: Principal, id: string, body: string): Promise<BookingDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const exists = await tx.booking.count({ where: { tenantId, id, ...branchScope(principal) } });
      if (!exists) throw notFound('booking');
      await tx.bookingNote.create({
        data: { tenantId, bookingId: id, authorId: principal.userId, body },
      });
      return this.detail(tx, tenantId, principal, id);
    });
  }

  // --- Internals ---------------------------------------------------------------------

  /** The exclusion constraints are the last line of defence; say so helpfully if they fire. */
  private async guarded<T>(work: Promise<T>): Promise<T> {
    try {
      return await work;
    } catch (error) {
      if (isOverlapViolation(error)) {
        throw notAvailable('Someone else has just booked this. Check availability and try again.');
      }
      throw error;
    }
  }

  private async bookableCustomer(
    tx: TenantTx,
    tenantId: string,
    customerId: string,
  ): Promise<BookableCustomer> {
    const customer = await tx.customer.findFirst({
      where: { tenantId, id: customerId },
      select: { id: true, groupTag: true, status: true },
    });
    if (!customer) throw invalid('customerId', 'That customer was not found');
    if (customer.status === 'BLOCKED') {
      throw invalid('customerId', 'This customer is blocked from making bookings');
    }
    if (customer.status === 'ARCHIVED') throw invalid('customerId', 'This customer is archived');
    return customer;
  }

  /**
   * Quotes every item for a period and checks the answers can be booked: the
   * products are active, the rental rules are kept (unless overridden), and the
   * discount code, when given, applies to something.
   */
  private async price(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    request: {
      branchId: string;
      items: BookingCreateInput['items'];
      start: Date;
      end: Date;
      customerTag: string | null;
      discountCode: string | null;
      heldDiscountId: string | null;
      overrideRules: boolean;
      now: Date;
    },
  ): Promise<{ items: PricedItem[]; discountId: string | null }> {
    const items: PricedItem[] = [];
    const broken: ApiErrorDetail[] = [];
    for (const [index, input] of request.items.entries()) {
      const product = await tx.rentalProduct.findFirst({
        where: { tenantId, id: input.productId },
        select: { id: true, name: true, inventoryModel: true, status: true },
      });
      if (!product) throw invalid(`items.${index}.productId`, 'That product was not found');
      if (product.status !== 'ACTIVE') {
        throw invalid(
          `items.${index}.productId`,
          `${product.name} is not active, so it cannot be booked`,
        );
      }
      if (product.inventoryModel === 'QUANTITY') {
        await requireVariant(tx, tenantId, product.id, input.variantId, `items.${index}.variantId`);
      }
      const quote = await this.quotes.quoteIn(
        tx,
        tenantId,
        principal,
        {
          productId: input.productId,
          variantId: input.variantId,
          branchId: request.branchId,
          start: request.start.toISOString(),
          end: request.end.toISOString(),
          quantity: input.quantity,
          addOns: input.addOns,
          discountCode: request.discountCode,
          // From the customer's record, never from the request.
          customerTag: request.customerTag,
        },
        request.now,
        { heldDiscountId: request.heldDiscountId },
      );
      for (const issue of quote.issues) {
        broken.push({ path: `items.${index}`, message: `${product.name}: ${issue.message}` });
      }
      items.push({ input, index, product, quote });
    }
    if (broken.length > 0 && !request.overrideRules) {
      throw new AppException(
        422,
        BookingErrorCodes.RULES_BROKEN,
        'This period breaks the rental rules.',
        broken,
      );
    }

    let discountId: string | null = null;
    if (request.discountCode) {
      const applied = items.some((item) => item.quote.discountCodeMessage === null);
      if (!applied) {
        throw invalid(
          'discountCode',
          items[0]?.quote.discountCodeMessage ?? 'This code is not valid.',
        );
      }
      const discount = await tx.discount.findFirst({
        where: { tenantId, code: request.discountCode },
        select: { id: true },
      });
      discountId = discount?.id ?? null;
    }
    return { items, discountId };
  }

  /**
   * Counts the booking's discount code as used, once. The comparison with the
   * limit happens in the update itself, so two bookings cannot both take the
   * last use.
   */
  private async countDiscount(tx: TenantTx, tenantId: string, bookingId: string): Promise<void> {
    const booking = await tx.booking.findFirst({
      where: { tenantId, id: bookingId },
      select: { discountId: true, discountCounted: true },
    });
    if (!booking?.discountId || booking.discountCounted) return;
    const discount = await tx.discount.findFirst({
      where: { tenantId, id: booking.discountId },
      select: { id: true },
    });
    // The code was deleted after the booking was priced: the price stands.
    if (discount) {
      const counted = await tx.discount.updateMany({
        where: {
          tenantId,
          id: discount.id,
          OR: [{ maxUses: null }, { usedCount: { lt: tx.discount.fields.maxUses } }],
        },
        data: { usedCount: { increment: 1 } },
      });
      if (counted.count === 0) {
        throw conflict(
          'The discount code on this booking has been used up by other bookings. Cancel it and book again without the code.',
        );
      }
    }
    await tx.booking.updateMany({
      where: { tenantId, id: bookingId },
      data: { discountCounted: true },
    });
  }

  /** Gives back every unit a booking holds. */
  private async release(tx: TenantTx, tenantId: string, bookingId: string, now: Date) {
    await tx.bookingAllocation.updateMany({
      where: { tenantId, active: true, item: { bookingId } },
      data: { active: false, releasedAt: now },
    });
  }

  private async freeReference(tx: TenantTx, tenantId: string): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const reference = bookingReference(randomBytes(6));
      const taken = await tx.booking.count({ where: { tenantId, reference } });
      if (taken === 0) return reference;
    }
    throw conflict('Could not find a free booking reference. Try again.');
  }

  private async detail(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    id: string,
  ): Promise<BookingDetail> {
    const row = await tx.booking.findFirst({
      where: { tenantId, id, ...branchScope(principal) },
      include: {
        ...summaryInclude,
        history: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] },
        notes: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] },
      },
    });
    if (!row) throw notFound('booking');
    const [items, timezone, names, series] = await Promise.all([
      tx.bookingItem.findMany({
        where: { tenantId, bookingId: id },
        include: itemInclude,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      tenantTimezone(tx, tenantId),
      userNames(tx, [
        ...row.history.map((entry) => entry.actorId),
        ...row.notes.map((note) => note.authorId),
      ]),
      row.recurrenceId
        ? tx.booking.findMany({
            where: { tenantId, recurrenceId: row.recurrenceId, id: { not: id } },
            select: { id: true, reference: true, startsAt: true, status: true },
            orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
            take: 60,
          })
        : [],
    ]);
    const person = (userId: string | null) =>
      userId ? { id: userId, name: names.get(userId) ?? 'Someone' } : null;
    return {
      ...toSummary(row, timezone),
      customer: { id: row.customer.id, displayName: customerName(row.customer) },
      customerContact: { email: row.customer.email, phone: row.customer.phone },
      rentalCharges: row.rentalCharges.toFixed(2),
      depositAmount: row.depositAmount.toFixed(2),
      discountCode: row.discountCode,
      customerNote: row.customerNote,
      cancellationReason: row.cancellationReason,
      confirmedAt: row.confirmedAt?.toISOString() ?? null,
      closedAt: row.closedAt?.toISOString() ?? null,
      items: items.map(toItem),
      history: row.history.map((entry) => ({
        id: entry.id,
        fromStatus: entry.fromStatus,
        toStatus: entry.toStatus,
        actor: person(entry.actorId),
        reason: entry.reason,
        createdAt: entry.createdAt.toISOString(),
      })),
      notes: row.notes.map((note) => ({
        id: note.id,
        author: person(note.authorId),
        body: note.body,
        createdAt: note.createdAt.toISOString(),
      })),
      // What this person may do, not just what the status allows.
      actions: principal.permissions.has('bookings.manage') ? actionsFor(row.status) : [],
      series: series.map((other) => ({
        id: other.id,
        reference: other.reference,
        startsAt: other.startsAt.toISOString(),
        status: other.status,
      })),
    };
  }
}

/** The optional extras an item was booked with, read back from its stored price. */
export function addOnsOf(snapshot: unknown): { addOnId: string; quantity: number }[] {
  const lines = (snapshot as PricingSnapshot | null)?.quote?.breakdown?.addOns ?? [];
  return lines
    .filter((line): line is typeof line & { sourceId: string } => line.sourceId !== null)
    .map((line) => ({ addOnId: line.sourceId, quantity: line.quantity }));
}
