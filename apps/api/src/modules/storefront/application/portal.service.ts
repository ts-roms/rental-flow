import { Injectable } from '@nestjs/common';
import { ZERO, expireBookingHolds, type Prisma } from '@rentflow/database';
import {
  ErrorCodes,
  PaymentErrorCodes,
  StorefrontErrorCodes,
  type BookingFinance,
  type BookingStatus,
  type DownloadLink,
  type PaginationMeta,
  type PortalBookingAction,
  type PortalBookingDetail,
  type PortalBookingSummary,
  type PortalCheckout,
  type PortalDashboard,
  type PortalMoney,
  type PortalRequest,
  type PricingSnapshot,
  type StoreQuote,
} from '@rentflow/types';
import {
  totalPages,
  type OnlineBookingInput,
  type PortalBookingQuery,
  type PortalCancelInput,
  type PortalRequestInput,
  type StoreQuoteInput,
} from '@rentflow/validation';
import { TenantDb } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import { currentRequestContext, type Principal } from '../../../common/http/request-context.js';
import { RedisService } from '../../../common/redis/redis.service.js';
import { StorageService } from '../../../common/storage/storage.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { isUniqueViolation } from '../../auth/infrastructure/identity.repository.js';
import { BookingsService } from '../../bookings/application/bookings.service.js';
import {
  summaryInclude,
  toSummary,
  type SummaryRow,
} from '../../bookings/application/bookings.support.js';
import { conflict, invalid, notFound } from '../../catalog/application/catalog.support.js';
import { loadPosition } from '../../payments/application/finance.support.js';
import { PaymentsService } from '../../payments/application/payments.service.js';
import { PaymentProviders } from '../../payments/providers/payment-providers.js';
import { StoreAccess, type Store, type StoreCustomer } from './store-access.service.js';
import { StoreAvailabilityService } from './store-availability.service.js';
import { Notifier } from '../../notifications/application/notifier.service.js';

/** Bookings one customer may have waiting for an answer at the same time. */
const MAX_PENDING_BOOKINGS = 5;
const MAX_OPEN_REQUESTS = 20;
/** A second identical booking inside this window is the first one sent twice. */
const DUPLICATE_WINDOW_MS = 2 * 60_000;
const BOOKING_LOCK_SECONDS = 30;
/** Statuses in which money can still be owed. */
const OWING: BookingStatus[] = ['PENDING', 'CONFIRMED', 'CHECKED_OUT', 'COMPLETED'];

const requestInclude = { booking: { select: { id: true, reference: true } } } as const;
type RequestRow = Prisma.CustomerRequestGetPayload<{ include: typeof requestInclude }>;

export const toPortalRequest = (row: RequestRow): PortalRequest => ({
  id: row.id,
  type: row.type,
  status: row.status,
  booking: row.booking,
  message: row.message,
  requestedStartsAt: row.requestedStartsAt?.toISOString() ?? null,
  requestedEndsAt: row.requestedEndsAt?.toISOString() ?? null,
  response: row.response,
  handledAt: row.handledAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
});

function toMoney(finance: BookingFinance): PortalMoney {
  return {
    currency: finance.currency,
    charges: finance.charges,
    deposit: finance.deposit,
    extraCharges: finance.extraCharges
      .filter((charge) => charge.status !== 'WAIVED')
      .map((charge) => ({
        id: charge.id,
        type: charge.type,
        description: charge.description,
        amount: charge.due,
        paid: charge.paid,
        outstanding: charge.outstanding,
      })),
    totalDue: finance.totalDue,
    totalPaid: finance.totalPaid,
    totalOutstanding: finance.totalOutstanding,
    pendingPayments: finance.pendingPayments,
    payments: finance.payments.map((payment) => ({
      id: payment.id,
      method: payment.method,
      status: payment.status,
      amount: payment.amount,
      refundedAmount: payment.refundedAmount,
      receivedAt: payment.receivedAt,
      createdAt: payment.createdAt,
      receipt: payment.receipt
        ? { documentId: payment.receipt.documentId, number: payment.receipt.number }
        : null,
    })),
    refunds: finance.refunds.map((refund) => ({
      id: refund.id,
      status: refund.status,
      amount: refund.amount,
      method: refund.method,
      ofDeposit: refund.targetType === 'DEPOSIT',
      createdAt: refund.createdAt,
    })),
    depositHistory: finance.depositMovements.map((movement) => ({
      id: movement.id,
      type: movement.type,
      amount: movement.amount,
      createdAt: movement.createdAt,
    })),
  };
}

/**
 * A customer's own side of the business: their bookings, what they owe, their
 * papers, and what they ask for.
 *
 * Every read and write here starts from the customer record of the signed-in
 * person and filters by it. A booking, payment, document or request that
 * belongs to someone else is answered exactly as one that does not exist.
 */
@Injectable()
export class PortalService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: StoreAccess,
    private readonly bookings: BookingsService,
    private readonly payments: PaymentsService,
    private readonly providers: PaymentProviders,
    private readonly storeAvailability: StoreAvailabilityService,
    private readonly storage: StorageService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    private readonly notifier: Notifier,
  ) {}

  // --- Reading -----------------------------------------------------------------------

  async dashboard(store: Store, principal: Principal, now = new Date()): Promise<PortalDashboard> {
    const customer = await this.access.requireCustomer(store, principal.userId);
    return this.tenantDb.runAs(store.id, async (tx, tenantId) => {
      await expireBookingHolds(tx, now, tenantId);
      const mine = { tenantId, customerId: customer.id };
      const [upcoming, active, owing, openRequests] = await Promise.all([
        tx.booking.findMany({
          where: { ...mine, status: { in: ['PENDING', 'CONFIRMED'] }, endsAt: { gt: now } },
          include: summaryInclude,
          orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
          take: 5,
        }),
        tx.booking.findMany({
          where: { ...mine, status: 'CHECKED_OUT' },
          include: summaryInclude,
          orderBy: [{ endsAt: 'asc' }, { id: 'asc' }],
          take: 5,
        }),
        tx.booking.findMany({
          where: { ...mine, status: { in: OWING } },
          select: { id: true },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
        tx.customerRequest.count({ where: { ...mine, status: 'OPEN' } }),
      ]);
      let total = ZERO;
      const owed = new Map<string, string>();
      for (const { id } of owing) {
        const position = await loadPosition(tx, tenantId, id);
        if (!position) continue;
        total = total.plus(position.totalOutstanding);
        owed.set(id, position.totalOutstanding.toFixed(2));
      }
      const summarize = (row: SummaryRow) => this.summary(row, store, owed.get(row.id) ?? '0.00');
      return {
        upcoming: upcoming.map(summarize),
        active: active.map(summarize),
        totalOutstanding: total.toFixed(2),
        currency: store.currency,
        openRequests,
      };
    });
  }

  async list(
    store: Store,
    principal: Principal,
    query: PortalBookingQuery,
    now = new Date(),
  ): Promise<{ items: PortalBookingSummary[]; pagination: PaginationMeta }> {
    const customer = await this.access.requireCustomer(store, principal.userId);
    return this.tenantDb.runAs(store.id, async (tx, tenantId) => {
      await expireBookingHolds(tx, now, tenantId);
      const upcoming: Prisma.BookingWhereInput = {
        status: { in: ['PENDING', 'CONFIRMED'] },
        endsAt: { gt: now },
      };
      const view: Record<PortalBookingQuery['view'], Prisma.BookingWhereInput> = {
        all: {},
        upcoming,
        active: { status: 'CHECKED_OUT' },
        past: { NOT: [upcoming, { status: 'CHECKED_OUT' }] },
      };
      const where: Prisma.BookingWhereInput = {
        tenantId,
        customerId: customer.id,
        ...view[query.view],
      };
      const [total, rows] = await Promise.all([
        tx.booking.count({ where }),
        tx.booking.findMany({
          where,
          include: summaryInclude,
          orderBy:
            query.view === 'upcoming'
              ? [{ startsAt: 'asc' }, { id: 'asc' }]
              : [{ startsAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      const items: PortalBookingSummary[] = [];
      for (const row of rows) {
        const position = OWING.includes(row.status)
          ? await loadPosition(tx, tenantId, row.id)
          : null;
        items.push(this.summary(row, store, position?.totalOutstanding.toFixed(2) ?? '0.00'));
      }
      return {
        items,
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: totalPages(total, query.pageSize),
        },
      };
    });
  }

  async get(
    store: Store,
    principal: Principal,
    id: string,
    now = new Date(),
  ): Promise<PortalBookingDetail> {
    const customer = await this.access.requireCustomer(store, principal.userId);
    return this.detail(store, principal, customer, id, now);
  }

  /** A price for the signed-in customer, with their own customer group applied. */
  async quote(store: Store, principal: Principal, input: StoreQuoteInput): Promise<StoreQuote> {
    const customer = await this.access.requireCustomer(store, principal.userId);
    return this.storeAvailability.quote(store, input, {
      userId: principal.userId,
      groupTag: customer.groupTag,
    });
  }

  // --- Booking -----------------------------------------------------------------------

  /**
   * Books online. The booking waits for the business to confirm it and holds
   * its units meanwhile, for as long as the business has set.
   */
  async book(
    store: Store,
    principal: Principal,
    input: OnlineBookingInput,
    now = new Date(),
  ): Promise<PortalBookingDetail> {
    if (!store.canBook) {
      throw new AppException(
        409,
        StorefrontErrorCodes.ONLINE_BOOKING_OFF,
        'This business is not taking bookings online. Contact them to book.',
      );
    }
    const customer = await this.access.requireCustomer(store, principal.userId);
    if (customer.status === 'BLOCKED') {
      throw new AppException(
        403,
        StorefrontErrorCodes.CUSTOMER_BLOCKED,
        'This business is not taking bookings from this account. Contact them.',
      );
    }
    if (!principal.emailVerified) {
      throw new AppException(
        403,
        StorefrontErrorCodes.EMAIL_NOT_VERIFIED,
        'Confirm your email address before booking. We sent you a link when you signed up.',
      );
    }
    if (Date.parse(input.startsAt) < now.getTime() - 5 * 60_000) {
      throw invalid('startsAt', 'Choose a start time that has not passed');
    }

    const release = await this.lockCustomer(store, customer.id);
    try {
      const existing = await this.tenantDb.runAs(store.id, async (tx, tenantId) => {
        await expireBookingHolds(tx, now, tenantId);
        const mine = { tenantId, customerId: customer.id, status: 'PENDING' as const };
        const pending = await tx.booking.findMany({
          where: mine,
          select: {
            id: true,
            branchId: true,
            startsAt: true,
            endsAt: true,
            createdAt: true,
            items: { select: { productId: true, variantId: true, quantity: true } },
          },
        });
        const key = (items: { productId: string; variantId: string | null; quantity: number }[]) =>
          items
            .map((item) => `${item.productId}:${item.variantId ?? ''}:${item.quantity}`)
            .sort()
            .join('|');
        const wanted = key(input.items);
        const twin = pending.find(
          (booking) =>
            booking.branchId === input.branchId &&
            booking.startsAt.getTime() === Date.parse(input.startsAt) &&
            booking.endsAt.getTime() === Date.parse(input.endsAt) &&
            now.getTime() - booking.createdAt.getTime() < DUPLICATE_WINDOW_MS &&
            key(booking.items) === wanted,
        );
        if (twin) return twin.id;
        if (pending.length >= MAX_PENDING_BOOKINGS) {
          throw new AppException(
            409,
            StorefrontErrorCodes.TOO_MANY_PENDING,
            `You have ${pending.length} bookings waiting for an answer. Wait for the business to reply, or cancel one.`,
          );
        }
        const shown = await tx.rentalProduct.count({
          where: {
            tenantId,
            id: { in: input.items.map((item) => item.productId) },
            status: 'ACTIVE',
            category: { status: 'ACTIVE' },
          },
        });
        if (shown !== new Set(input.items.map((item) => item.productId)).size) {
          throw invalid('items', 'One of these products is no longer offered');
        }
        return null;
      });
      if (existing) return await this.detail(store, principal, customer, existing, now);

      const created = await this.access.run(store, principal.userId, (actor) =>
        this.bookings.create(
          actor,
          {
            customerId: customer.id,
            branchId: input.branchId,
            startsAt: input.startsAt,
            endsAt: input.endsAt,
            channel: 'ONLINE',
            status: 'PENDING',
            holdMinutes: store.onlineHoldMinutes,
            discountCode: input.discountCode,
            customerNote: input.customerNote,
            overrideRules: false,
            items: input.items.map((item) => ({ ...item, unitIds: [] })),
            repeat: null,
          },
          now,
        ),
      );
      return await this.detail(store, principal, customer, created.id, now);
    } finally {
      await release();
    }
  }

  /** Cancels a booking the business has not confirmed yet. After that it takes a request. */
  async cancel(
    store: Store,
    principal: Principal,
    id: string,
    input: PortalCancelInput,
    now = new Date(),
  ): Promise<PortalBookingDetail> {
    const customer = await this.access.requireCustomer(store, principal.userId);
    const booking = await this.tenantDb.runAs(store.id, (tx, tenantId) =>
      tx.booking.findFirst({
        where: { tenantId, id, customerId: customer.id },
        select: { status: true },
      }),
    );
    if (!booking) throw notFound('booking');
    if (booking.status !== 'PENDING') {
      throw new AppException(
        409,
        ErrorCodes.CONFLICT,
        booking.status === 'CONFIRMED'
          ? 'This booking is confirmed. Ask the business to cancel it.'
          : 'This booking can no longer be cancelled.',
      );
    }
    await this.access.run(store, principal.userId, (actor) =>
      this.bookings.cancel(
        actor,
        id,
        input.reason ? `Cancelled by the customer: ${input.reason}` : 'Cancelled by the customer',
      ),
    );
    await this.tenantDb.runAs(store.id, (tx, tenantId) =>
      this.notifier.booking(tx, tenantId, id, 'booking.cancelled_by_customer'),
    );
    return this.detail(store, principal, customer, id, now);
  }

  // --- Requests ----------------------------------------------------------------------

  async requests(store: Store, principal: Principal): Promise<PortalRequest[]> {
    const customer = await this.access.requireCustomer(store, principal.userId);
    return this.tenantDb.runAs(store.id, async (tx, tenantId) => {
      const rows = await tx.customerRequest.findMany({
        where: { tenantId, customerId: customer.id },
        include: requestInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 100,
      });
      return rows.map(toPortalRequest);
    });
  }

  async createRequest(
    store: Store,
    principal: Principal,
    input: PortalRequestInput,
  ): Promise<PortalRequest> {
    const customer = await this.access.requireCustomer(store, principal.userId);
    try {
      return await this.access.run(store, principal.userId, () =>
        this.tenantDb.run(async (tx, tenantId) => {
          const open = await tx.customerRequest.count({
            where: { tenantId, customerId: customer.id, status: 'OPEN' },
          });
          if (open >= MAX_OPEN_REQUESTS) {
            throw conflict('You have many requests waiting. Wait for the business to answer them.');
          }
          if (input.bookingId) {
            const booking = await tx.booking.findFirst({
              where: { tenantId, id: input.bookingId, customerId: customer.id },
              select: { status: true, endsAt: true },
            });
            if (!booking) throw invalid('bookingId', 'That booking was not found');
            const allowed: Record<PortalRequestInput['type'], BookingStatus[] | null> = {
              CANCELLATION: ['PENDING', 'CONFIRMED'],
              RESCHEDULE: ['PENDING', 'CONFIRMED'],
              EXTENSION: ['CONFIRMED', 'CHECKED_OUT'],
              SUPPORT: null,
            };
            const statuses = allowed[input.type];
            if (statuses && !statuses.includes(booking.status)) {
              throw conflict(
                `This booking is ${booking.status.toLowerCase().replace('_', ' ')}, so this cannot be asked for any more.`,
              );
            }
            if (
              input.type === 'EXTENSION' &&
              input.requestedEndsAt &&
              Date.parse(input.requestedEndsAt) <= booking.endsAt.getTime()
            ) {
              throw invalid('requestedEndsAt', 'Choose a time after the current return time');
            }
          }
          const row = await tx.customerRequest.create({
            data: {
              tenantId,
              customerId: customer.id,
              bookingId: input.bookingId,
              type: input.type,
              message: input.message,
              requestedStartsAt: input.requestedStartsAt ? new Date(input.requestedStartsAt) : null,
              requestedEndsAt: input.requestedEndsAt ? new Date(input.requestedEndsAt) : null,
            },
            include: requestInclude,
          });
          await this.audit.record(tx, {
            action: 'customer_request.created',
            entityType: 'customer_request',
            entityId: row.id,
            metadata: { type: row.type, bookingId: row.bookingId },
          });
          const about = { requestType: row.type.toLowerCase() };
          if (row.bookingId) {
            await this.notifier.booking(tx, tenantId, row.bookingId, 'request.new', about, {
              occurrence: row.id,
            });
          } else {
            const who = await tx.customer.findFirst({
              where: { tenantId, id: customer.id },
              select: { firstName: true, lastName: true },
            });
            await this.notifier.raise(tx, {
              tenantId,
              event: 'request.new',
              to: { branchId: null },
              entityType: 'customer_request',
              entityId: row.id,
              link: '/app/requests',
              variables: {
                ...about,
                customerName: [who?.firstName, who?.lastName].filter(Boolean).join(' '),
                reference: 'a general question',
              },
            });
          }
          return toPortalRequest(row);
        }),
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('You have already asked for this and it is waiting for an answer.');
      }
      throw error;
    }
  }

  async withdrawRequest(store: Store, principal: Principal, id: string): Promise<PortalRequest> {
    const customer = await this.access.requireCustomer(store, principal.userId);
    return this.access.run(store, principal.userId, () =>
      this.tenantDb.run(async (tx, tenantId) => {
        const changed = await tx.customerRequest.updateMany({
          where: { tenantId, id, customerId: customer.id, status: 'OPEN' },
          data: { status: 'WITHDRAWN' },
        });
        const row = await tx.customerRequest.findFirst({
          where: { tenantId, id, customerId: customer.id },
          include: requestInclude,
        });
        if (!row) throw notFound('request');
        if (changed.count === 0) throw conflict('This request has already been answered.');
        return toPortalRequest(row);
      }),
    );
  }

  // --- Papers and payment ------------------------------------------------------------

  /** A short-lived link to one of the customer's own agreements or receipts. */
  async download(store: Store, principal: Principal, documentId: string): Promise<DownloadLink> {
    const customer = await this.access.requireCustomer(store, principal.userId);
    const row = await this.tenantDb.runAs(store.id, async (tx, tenantId) => {
      const row = await tx.document.findFirst({
        where: {
          tenantId,
          id: documentId,
          status: 'READY',
          kind: { in: ['CONTRACT', 'RECEIPT'] },
          booking: { customerId: customer.id },
        },
      });
      if (!row) throw notFound('file');
      await tx.documentDownload.create({
        data: {
          tenantId,
          documentId: row.id,
          userId: principal.userId,
          ipAddress: currentRequestContext()?.ip ?? null,
        },
      });
      return row;
    });
    const signed = await this.storage.signDownload(row.storageKey, row.fileName, row.mimeType);
    return {
      url: signed.url,
      expiresAt: signed.expiresAt.toISOString(),
      fileName: row.fileName,
      mimeType: row.mimeType,
    };
  }

  /** The receipt for one of the customer's own payments, issued now if it has not been. */
  async receipt(store: Store, principal: Principal, paymentId: string): Promise<DownloadLink> {
    const customer = await this.access.requireCustomer(store, principal.userId);
    const payment = await this.tenantDb.runAs(store.id, (tx, tenantId) =>
      tx.payment.findFirst({
        where: { tenantId, id: paymentId, customerId: customer.id },
        select: { id: true, status: true },
      }),
    );
    if (!payment) throw notFound('payment');
    if (payment.status !== 'SUCCEEDED') {
      throw conflict('A receipt is available once the payment has been received.');
    }
    const issued = await this.access.run(store, principal.userId, (actor) =>
      this.payments.receipt(actor, payment.id, new Date(), { asPayer: true }),
    );
    return this.download(store, principal, issued.documentId);
  }

  /**
   * Starts an online payment for everything the booking still owes. The money
   * counts only when the gateway confirms it; nothing here marks it as paid.
   */
  async payOnline(
    store: Store,
    principal: Principal,
    bookingId: string,
    idempotencyKey: string,
  ): Promise<PortalCheckout> {
    const provider = this.providers.active();
    if (!provider) {
      throw new AppException(
        409,
        PaymentErrorCodes.PROVIDER_UNAVAILABLE,
        'Online payment is not available. Pay the business directly.',
      );
    }
    const customer = await this.access.requireCustomer(store, principal.userId);
    const owned = await this.tenantDb.runAs(store.id, async (tx, tenantId) => {
      const booking = await tx.booking.findFirst({
        where: { tenantId, id: bookingId, customerId: customer.id },
        select: { id: true, status: true },
      });
      if (!booking) return null;
      const waiting = await tx.payment.findFirst({
        where: { tenantId, bookingId, method: 'ONLINE', status: 'PENDING' },
        orderBy: { createdAt: 'desc' },
        select: { id: true, amount: true, currency: true, checkoutUrl: true },
      });
      return { booking, waiting };
    });
    if (!owned) throw notFound('booking');
    // One checkout at a time: a second click returns the one already open.
    if (owned.waiting) {
      return {
        paymentId: owned.waiting.id,
        amount: owned.waiting.amount.toFixed(2),
        currency: owned.waiting.currency,
        checkoutUrl: owned.waiting.checkoutUrl,
        sandbox: provider.sandbox,
      };
    }
    if (owned.booking.status === 'PENDING') {
      throw conflict('Payment opens once the business has confirmed this booking.');
    }
    const payment = await this.access.run(store, principal.userId, async (actor) => {
      const finance = await this.payments.finance(actor, bookingId);
      if (Number(finance.totalOutstanding) <= 0) throw conflict('Nothing is owed on this booking.');
      return this.payments.record(actor, idempotencyKey, {
        bookingId,
        method: 'ONLINE',
        amount: finance.totalOutstanding,
        reference: '',
        note: 'Started by the customer online',
        verified: false,
      });
    });
    return {
      paymentId: payment.id,
      amount: payment.amount,
      currency: payment.currency,
      checkoutUrl: payment.checkoutUrl,
      sandbox: provider.sandbox,
    };
  }

  // --- Internals ---------------------------------------------------------------------

  private summary(row: SummaryRow, store: Store, outstanding: string): PortalBookingSummary {
    const summary = toSummary(row, store.timezone);
    return {
      id: summary.id,
      reference: summary.reference,
      status: summary.status,
      channel: summary.channel,
      branch: summary.branch,
      startsAt: summary.startsAt,
      endsAt: summary.endsAt,
      timezone: summary.timezone,
      currency: summary.currency,
      totalAmount: summary.totalAmount,
      outstanding,
      itemSummary: summary.itemSummary,
      holdExpiresAt: summary.holdExpiresAt,
      createdAt: summary.createdAt,
    };
  }

  private async detail(
    store: Store,
    principal: Principal,
    customer: StoreCustomer,
    id: string,
    now: Date,
  ): Promise<PortalBookingDetail> {
    const loaded = await this.tenantDb.runAs(store.id, async (tx, tenantId) => {
      await expireBookingHolds(tx, now, tenantId);
      const row = await tx.booking.findFirst({
        where: { tenantId, id, customerId: customer.id },
        include: {
          ...summaryInclude,
          items: {
            include: {
              product: { select: { id: true, slug: true, name: true } },
              variant: { select: { id: true, name: true } },
            },
            orderBy: { createdAt: 'asc' },
          },
          history: { select: { toStatus: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
        },
      });
      if (!row) return null;
      const [rental, contracts, requests, settings] = await Promise.all([
        tx.rental.findFirst({
          where: { tenantId, bookingId: id },
          include: { extensions: { orderBy: { createdAt: 'asc' } } },
        }),
        tx.rentalContract.findMany({
          where: { tenantId, bookingId: id, status: { not: 'VOID' } },
          orderBy: { createdAt: 'desc' },
        }),
        tx.customerRequest.findMany({
          where: { tenantId, bookingId: id, customerId: customer.id },
          include: requestInclude,
          orderBy: { createdAt: 'desc' },
        }),
        tx.businessSettings.findUnique({
          where: { tenantId },
          select: { paymentInstructions: true },
        }),
      ]);
      return { row, rental, contracts, requests, settings };
    });
    if (!loaded) throw notFound('booking');
    const { row, rental, contracts, requests, settings } = loaded;
    const finance = await this.access.run(store, principal.userId, (actor) =>
      this.payments.finance(actor, id, now),
    );
    const money = toMoney(finance);

    const openTypes = new Set(
      requests.filter((request) => request.status === 'OPEN').map((request) => request.type),
    );
    const actions: PortalBookingAction[] = [];
    if (row.status === 'PENDING') actions.push('cancel');
    if (row.status === 'CONFIRMED' && !openTypes.has('CANCELLATION')) {
      actions.push('request_cancellation');
    }
    if ((row.status === 'PENDING' || row.status === 'CONFIRMED') && !openTypes.has('RESCHEDULE')) {
      actions.push('request_reschedule');
    }
    if (
      (row.status === 'CONFIRMED' || row.status === 'CHECKED_OUT') &&
      !openTypes.has('EXTENSION')
    ) {
      actions.push('request_extension');
    }
    if (
      this.providers.active() !== null &&
      row.status !== 'PENDING' &&
      OWING.includes(row.status) &&
      Number(money.totalOutstanding) > 0
    ) {
      actions.push('pay_online');
    }

    return {
      ...this.summary(row, store, money.totalOutstanding),
      customerNote: row.customerNote,
      cancellationReason: row.cancellationReason,
      rentalCharges: row.rentalCharges.toFixed(2),
      depositAmount: row.depositAmount.toFixed(2),
      items: row.items.map((item) => ({
        id: item.id,
        product: item.product,
        variant: item.variant,
        quantity: item.quantity,
        rentalCharges: item.rentalCharges.toFixed(2),
        depositAmount: item.depositAmount.toFixed(2),
        totalAmount: item.totalAmount.toFixed(2),
        breakdown: (item.pricingSnapshot as unknown as PricingSnapshot).quote.breakdown,
      })),
      history: row.history.map((entry) => ({
        status: entry.toStatus,
        at: entry.createdAt.toISOString(),
      })),
      money,
      rental: rental
        ? {
            status: rental.status,
            checkedOutAt: rental.checkedOutAt.toISOString(),
            dueAt: rental.dueAt.toISOString(),
            returnedAt: rental.returnedAt?.toISOString() ?? null,
            overdue: rental.status === 'ACTIVE' && rental.dueAt.getTime() < now.getTime(),
            extensions: rental.extensions.map((extension) => ({
              id: extension.id,
              previousDueAt: extension.previousDueAt.toISOString(),
              newDueAt: extension.newDueAt.toISOString(),
              createdAt: extension.createdAt.toISOString(),
            })),
          }
        : null,
      contracts: contracts.map((contract) => ({
        id: contract.id,
        number: contract.number,
        status: contract.status,
        documentId: contract.documentId,
        issuedAt: contract.createdAt.toISOString(),
        acknowledgedAt: contract.acknowledgedAt?.toISOString() ?? null,
      })),
      requests: requests.map(toPortalRequest),
      paymentInstructions: settings?.paymentInstructions ?? '',
      actions,
    };
  }

  /**
   * Lets one booking at a time through for a customer, so a form sent twice
   * cannot make two bookings. Without Redis the check for a twin still runs;
   * it is only no longer airtight against two requests in the same instant.
   */
  private async lockCustomer(store: Store, customerId: string): Promise<() => Promise<void>> {
    const key = `store:book:${store.id}:${customerId}`;
    let held: boolean;
    try {
      held = (await this.redis.client.set(key, '1', 'EX', BOOKING_LOCK_SECONDS, 'NX')) === 'OK';
    } catch {
      return () => Promise.resolve();
    }
    if (!held) {
      throw conflict('Your booking is being made. Give it a moment before trying again.');
    }
    return async () => {
      await this.redis.client.del(key).catch(() => undefined);
    };
  }
}
