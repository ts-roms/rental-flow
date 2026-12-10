import { Injectable } from '@nestjs/common';
import { Decimal, ZERO, type Prisma } from '@rentflow/database';
import {
  PAYMENT_METHOD_LABELS,
  PAYMENT_TARGET_LABELS,
  PaymentErrorCodes,
  VERIFIED_PAYMENT_METHODS,
  type BookingFinance,
  type BookingFinanceAction,
  type ChargeRef,
  type DepositMovementInfo,
  type PaginationMeta,
  type PaymentAction,
  type PaymentConfig,
  type PaymentInfo,
  type PaymentTarget,
  type ReceiptInfo,
  type RefundInfo,
} from '@rentflow/types';
import {
  totalPages,
  type DepositDeductInput,
  type PaymentCreateInput,
  type PaymentQuery,
  type PaymentRejectInput,
  type PaymentVerifyInput,
  type RefundCreateInput,
  type RefundQuery,
} from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import {
  forbidden,
  lockBooking,
  spoken,
  tenantTimezone,
} from '../../bookings/application/bookings.support.js';
import {
  branchScope,
  conflict,
  invalid,
  notFound,
} from '../../catalog/application/catalog.support.js';
import { customerName } from '../../customers/application/customers.service.js';
import { DocumentsService } from '../../documents/application/documents.service.js';
import { userNames } from '../../inventory/application/inventory.support.js';
import { loadPricedProduct } from '../../pricing/application/pricing.support.js';
import { loadEffectiveRules } from '../../pricing/application/rental-rules.service.js';
import { cancellationRefundPercent } from '../../pricing/domain/rental-rules.js';
import { addLocalDays, fromLocal } from '../../pricing/domain/zoned-time.js';
import {
  deductionPosting,
  paymentPosting,
  refundPosting,
  spread,
  type PostingPart,
} from '../domain/posting.js';
import { buildReceiptPdf } from '../domain/receipt-pdf.js';
import { PaymentProviders } from '../providers/payment-providers.js';
import {
  chargeTypeOf,
  loadPosition,
  outstandingFor,
  owedOf,
  paidFor,
  toBalanceLine,
  type Position,
} from './finance.support.js';
import { IdempotencyService } from './idempotency.service.js';
import { LedgerService } from './ledger.service.js';
import { Notifier } from '../../notifications/application/notifier.service.js';
import { moneyText } from '@rentflow/database';

const wrongStatus = (message: string) =>
  new AppException(409, PaymentErrorCodes.INVALID_PAYMENT_STATUS, message);
const providerUnavailable = (message: string) =>
  new AppException(503, PaymentErrorCodes.PROVIDER_UNAVAILABLE, message);

/** Bookings money can be taken for. */
const PAYABLE = new Set(['PENDING', 'CONFIRMED', 'CHECKED_OUT', 'COMPLETED']);
/** How far ahead of the server's clock "received at" may be. */
const CLOCK_SKEW_MS = 5 * 60_000;

const customerSelect = {
  select: { id: true, type: true, firstName: true, lastName: true, companyName: true },
} as const;
const chargeSelect = { select: { id: true, type: true, description: true } } as const;

const paymentInclude = {
  booking: { select: { id: true, reference: true } },
  customer: customerSelect,
  branch: { select: { id: true, name: true, timezone: true } },
  allocations: {
    include: { charge: chargeSelect },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
  refunds: {
    where: { status: { in: ['PENDING', 'SUCCEEDED'] } },
    select: { targetType: true, chargeId: true, amount: true },
  },
  receipt: true,
} satisfies Prisma.PaymentInclude;
type PaymentRow = Prisma.PaymentGetPayload<{ include: typeof paymentInclude }>;

const refundInclude = {
  booking: { select: { id: true, reference: true } },
  charge: chargeSelect,
} satisfies Prisma.RefundInclude;
type RefundRow = Prisma.RefundGetPayload<{ include: typeof refundInclude }>;

const sum = (values: readonly Decimal[]): Decimal =>
  values.reduce((total, value) => total.plus(value), ZERO);
const show = (amount: Decimal, currency: string) => `${currency} ${amount.toFixed(2)}`;
const targetName = (target: PaymentTarget, charge: ChargeRef | null) =>
  charge ? charge.description : PAYMENT_TARGET_LABELS[target].toLowerCase();

interface Part {
  target: PaymentTarget;
  chargeId: string | null;
  amount: Decimal;
}

/** What comes back from a money-moving step, kept for a repeated request. */
interface Done {
  id: string;
}

/**
 * Payments, security deposits and refunds of a booking.
 *
 * Every change runs with the booking locked, so two people taking money for
 * the same booking at once cannot together take more than is owed. Nothing
 * here is ever edited after the fact: a payment that succeeded is corrected by
 * a refund, and each step writes its own balanced ledger entry.
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    private readonly idempotency: IdempotencyService,
    private readonly documents: DocumentsService,
    private readonly providers: PaymentProviders,
    private readonly notifier: Notifier,
  ) {}

  config(): PaymentConfig {
    return this.providers.config();
  }

  // --- Reading ------------------------------------------------------------------------

  list(
    principal: Principal,
    query: PaymentQuery,
  ): Promise<{ items: PaymentInfo[]; pagination: PaginationMeta }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const timezone = await tenantTimezone(tx, tenantId);
      const received: Prisma.DateTimeNullableFilter = {
        ...(query.from ? { gte: new Date(fromLocal(query.from, 0, timezone)) } : {}),
        ...(query.to ? { lt: new Date(fromLocal(addLocalDays(query.to, 1), 0, timezone)) } : {}),
      };
      const contains = (value: string) => ({ contains: value, mode: 'insensitive' as const });
      const where: Prisma.PaymentWhereInput = {
        tenantId,
        ...branchScope(principal),
        ...(query.branchId ? { AND: [{ branchId: query.branchId }] } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.method ? { method: query.method } : {}),
        ...(query.bookingId ? { bookingId: query.bookingId } : {}),
        ...(query.from || query.to ? { receivedAt: received } : {}),
        ...(query.q
          ? {
              OR: [
                { reference: contains(query.q) },
                { booking: { reference: contains(query.q) } },
                { customer: { firstName: contains(query.q) } },
                { customer: { lastName: contains(query.q) } },
                { customer: { companyName: contains(query.q) } },
                { receipt: { number: contains(query.q) } },
              ],
            }
          : {}),
      };
      const [total, rows] = await Promise.all([
        tx.payment.count({ where }),
        tx.payment.findMany({
          where,
          include: paymentInclude,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      return {
        items: await this.toPayments(tx, principal, rows, timezone),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: totalPages(total, query.pageSize),
        },
      };
    });
  }

  get(principal: Principal, id: string): Promise<PaymentInfo> {
    return this.tenantDb.run((tx, tenantId) => this.detail(tx, tenantId, principal, id));
  }

  refunds(
    principal: Principal,
    query: RefundQuery,
  ): Promise<{ items: RefundInfo[]; pagination: PaginationMeta }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const where: Prisma.RefundWhereInput = {
        tenantId,
        booking: {
          ...branchScope(principal),
          ...(query.branchId ? { AND: [{ branchId: query.branchId }] } : {}),
          ...(query.q ? { reference: { contains: query.q, mode: 'insensitive' } } : {}),
        },
        ...(query.status ? { status: query.status } : {}),
        ...(query.bookingId ? { bookingId: query.bookingId } : {}),
      };
      const [total, rows] = await Promise.all([
        tx.refund.count({ where }),
        tx.refund.findMany({
          where,
          include: refundInclude,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      const names = await userNames(
        tx,
        rows.map((row) => row.createdById),
      );
      return {
        items: rows.map((row) => toRefund(row, names)),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: totalPages(total, query.pageSize),
        },
      };
    });
  }

  /** Everything about one booking's money. */
  finance(principal: Principal, bookingId: string, now = new Date()): Promise<BookingFinance> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const position = await this.visible(tx, tenantId, principal, bookingId);
      const [payments, refunds, movements, customer, timezone] = await Promise.all([
        tx.payment.findMany({
          where: { tenantId, bookingId },
          include: paymentInclude,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
        tx.refund.findMany({
          where: { tenantId, bookingId },
          include: refundInclude,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
        tx.depositMovement.findMany({
          where: { tenantId, bookingId },
          include: { charge: chargeSelect },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
        tx.customer.findFirstOrThrow({
          where: { tenantId, id: position.booking.customerId },
          ...customerSelect,
        }),
        tenantTimezone(tx, tenantId),
      ]);
      const names = await userNames(tx, [
        ...refunds.map((row) => row.createdById),
        ...movements.map((row) => row.createdById),
      ]);
      const person = (id: string | null) =>
        id ? { id, name: names.get(id) ?? 'Former member' } : null;
      const paymentInfos = await this.toPayments(tx, principal, payments, timezone);

      const can = (permission: 'payments.record' | 'payments.refund') =>
        principal.permissions.has(permission);
      const depositFree = position.deposit.held.minus(position.deposit.refundsInProgress);
      const owesBesidesDeposit =
        position.charges.outstanding.gt(ZERO) ||
        position.extraCharges.some((charge) => charge.outstanding.gt(ZERO));
      const actions: BookingFinanceAction[] = [];
      if (
        can('payments.record') &&
        PAYABLE.has(position.booking.status) &&
        position.totalOutstanding.gt(ZERO)
      ) {
        actions.push('record_payment');
      }
      if (can('payments.refund') && depositFree.gt(ZERO) && owesBesidesDeposit) {
        actions.push('deduct_deposit');
      }
      if (
        can('payments.refund') &&
        (depositFree.gt(ZERO) || paymentInfos.some((payment) => payment.actions.includes('refund')))
      ) {
        actions.push('refund');
      }

      return {
        booking: {
          id: position.booking.id,
          reference: position.booking.reference,
          status: position.booking.status,
        },
        customer: { id: customer.id, displayName: customerName(customer) },
        currency: position.booking.currency,
        timezone,
        charges: toBalanceLine(position.charges),
        deposit: {
          required: position.deposit.required.toFixed(2),
          collected: position.deposit.collected.toFixed(2),
          deducted: position.deposit.deducted.toFixed(2),
          refunded: position.deposit.refunded.toFixed(2),
          held: position.deposit.held.toFixed(2),
          outstanding: position.deposit.outstanding.toFixed(2),
        },
        extraCharges: position.extraCharges.map((charge) => ({
          id: charge.id,
          type: charge.type,
          description: charge.description,
          status: charge.status,
          ...toBalanceLine(charge),
        })),
        totalDue: position.totalDue.toFixed(2),
        totalPaid: position.totalPaid.toFixed(2),
        totalOutstanding: position.totalOutstanding.toFixed(2),
        pendingPayments: position.pendingPayments.toFixed(2),
        cancellation: await this.cancellationTerms(tx, tenantId, position, now),
        payments: paymentInfos,
        refunds: refunds.map((row) => toRefund(row, names)),
        depositMovements: movements.map((row): DepositMovementInfo => ({
          id: row.id,
          type: row.type,
          amount: row.amount.toFixed(2),
          reason: row.reason,
          charge: row.charge,
          paymentId: row.paymentId,
          refundId: row.refundId,
          createdAt: row.createdAt.toISOString(),
          createdBy: person(row.createdById),
        })),
        actions,
      };
    });
  }

  // --- Taking money -------------------------------------------------------------------

  /**
   * Records money for a booking. Cash and card-terminal payments count at
   * once. A bank transfer or e-wallet payment waits to be checked against the
   * statement, unless someone allowed to verify records it as already checked.
   * An online payment is started with the gateway and counts when the gateway
   * confirms it.
   */
  async record(
    principal: Principal,
    key: string,
    input: PaymentCreateInput,
    now = new Date(),
  ): Promise<PaymentInfo> {
    const online = input.method === 'ONLINE';
    const provider = this.providers.active();
    if (online && !provider) {
      throw providerUnavailable('Online payments are not set up for this deployment.');
    }
    if (input.verified && !principal.permissions.has('payments.verify')) {
      throw forbidden('You are not allowed to record a payment as already verified.');
    }
    if (input.receivedAt && Date.parse(input.receivedAt) > now.getTime() + CLOCK_SKEW_MS) {
      throw invalid('receivedAt', 'This is in the future');
    }
    const succeeded =
      !online && (input.verified || !VERIFIED_PAYMENT_METHODS.includes(input.method));

    const { result, replayed } = await this.idempotency.run<Done>(
      key,
      'payment.record',
      input,
      async (tx, tenantId) => {
        await lockBooking(tx, tenantId, input.bookingId);
        const position = await this.visible(tx, tenantId, principal, input.bookingId);
        if (!PAYABLE.has(position.booking.status)) {
          throw wrongStatus(
            `This booking is ${position.booking.status.toLowerCase().replace('_', ' ')}, so no payment can be taken for it.`,
          );
        }
        const parts = this.partsFor(position, input);
        const payment = await tx.payment.create({
          data: {
            tenantId,
            bookingId: position.booking.id,
            customerId: position.booking.customerId,
            branchId: position.booking.branchId,
            method: input.method,
            provider: online ? (provider?.key ?? 'manual') : 'manual',
            amount: new Decimal(input.amount),
            currency: position.booking.currency,
            status: succeeded ? 'SUCCEEDED' : 'PENDING',
            reference: input.reference,
            note: input.note,
            receivedAt: succeeded ? new Date(input.receivedAt ?? now) : null,
            recordedById: principal.userId,
            verifiedById: succeeded && input.verified ? principal.userId : null,
          },
        });
        await tx.paymentAllocation.createMany({
          data: parts.map((part) => ({
            tenantId,
            paymentId: payment.id,
            targetType: part.target,
            chargeId: part.chargeId,
            amount: part.amount,
          })),
        });
        if (succeeded) await this.applySuccess(tx, tenantId, payment, parts, position);
        await this.audit.record(tx, {
          action: succeeded ? 'payment.received' : 'payment.recorded',
          entityType: 'payment',
          entityId: payment.id,
          metadata: {
            bookingId: payment.bookingId,
            method: payment.method,
            amount: payment.amount.toFixed(2),
            status: payment.status,
          },
        });
        return { id: payment.id };
      },
      now,
    );

    if (online && !replayed) await this.openCheckout(result.id);
    return this.get(principal, result.id);
  }

  /** Asks the gateway for a checkout, outside any database transaction. */
  private async openCheckout(paymentId: string): Promise<void> {
    const provider = this.providers.active();
    const payment = await this.tenantDb.run((tx, tenantId) =>
      tx.payment.findFirstOrThrow({
        where: { tenantId, id: paymentId },
        include: { booking: { select: { reference: true } } },
      }),
    );
    try {
      if (!provider) throw new Error('no provider');
      const checkout = await provider.createCheckout({
        paymentId,
        amount: payment.amount.toFixed(2),
        currency: payment.currency,
        description: `Booking ${payment.booking.reference}`,
      });
      await this.tenantDb.run((tx, tenantId) =>
        tx.payment.updateMany({
          where: { tenantId, id: paymentId, status: 'PENDING' },
          data: { providerRef: checkout.providerRef, checkoutUrl: checkout.checkoutUrl },
        }),
      );
    } catch {
      await this.tenantDb.run((tx, tenantId) =>
        tx.payment.updateMany({
          where: { tenantId, id: paymentId, status: 'PENDING', providerRef: null },
          data: { status: 'FAILED', failureReason: 'The payment gateway could not be reached.' },
        }),
      );
      throw providerUnavailable('The payment gateway could not be reached. Try again.');
    }
  }

  /** Confirms a transfer or e-wallet payment after checking it against the statement. */
  verify(
    principal: Principal,
    id: string,
    input: PaymentVerifyInput,
    now = new Date(),
  ): Promise<PaymentInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const payment = await this.lockedPayment(tx, tenantId, principal, id);
      if (payment.status !== 'PENDING') {
        throw wrongStatus(
          payment.status === 'SUCCEEDED'
            ? 'This payment has already been confirmed.'
            : 'This payment was rejected. Record it again if the money did arrive.',
        );
      }
      if (payment.method === 'ONLINE') {
        throw wrongStatus('An online payment is confirmed by the payment gateway, not by hand.');
      }
      const position = await this.visible(tx, tenantId, principal, payment.bookingId);
      const parts = payment.allocations.map((row) => ({
        target: row.targetType,
        chargeId: row.chargeId,
        amount: row.amount,
      }));
      const misfit = this.misfit(position, parts);
      if (misfit) {
        throw conflict(`${misfit} Reject this payment and record it again for what is still owed.`);
      }
      const updated = await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: 'SUCCEEDED',
          receivedAt: now,
          verifiedById: principal.userId,
          ...(input.reference ? { reference: input.reference } : {}),
        },
      });
      await this.applySuccess(tx, tenantId, updated, parts, position);
      await this.audit.record(tx, {
        action: 'payment.verified',
        entityType: 'payment',
        entityId: id,
        metadata: { bookingId: payment.bookingId, amount: payment.amount.toFixed(2) },
      });
      return this.detail(tx, tenantId, principal, id);
    });
  }

  /** Marks a payment that never arrived. Nothing was posted, so nothing is reversed. */
  reject(principal: Principal, id: string, input: PaymentRejectInput): Promise<PaymentInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const payment = await this.lockedPayment(tx, tenantId, principal, id);
      if (payment.status !== 'PENDING') {
        throw wrongStatus(
          payment.status === 'SUCCEEDED'
            ? 'This payment has been confirmed. Refund it instead.'
            : 'This payment has already been rejected.',
        );
      }
      if (payment.method === 'ONLINE' && payment.providerRef) {
        throw wrongStatus(
          'This payment is with the payment gateway, which will report its result.',
        );
      }
      await tx.payment.update({
        where: { id: payment.id },
        data: { status: 'FAILED', failureReason: input.reason, verifiedById: principal.userId },
      });
      await this.audit.record(tx, {
        action: 'payment.rejected',
        entityType: 'payment',
        entityId: id,
        metadata: { bookingId: payment.bookingId, reason: input.reason },
      });
      await this.notifier.booking(
        tx,
        tenantId,
        payment.bookingId,
        'payment.failed',
        { amount: moneyText(payment.currency, payment.amount) },
        { occurrence: payment.id },
      );
      return this.detail(tx, tenantId, principal, id);
    });
  }

  /**
   * Applies what the gateway reported about an online payment. Called with a
   * verified notification only. Returns what was done, for the event log.
   */
  settleFromGateway(
    tenantId: string,
    paymentId: string,
    outcome: { ok: boolean; amount: string | null; currency: string | null; reason: string },
    now = new Date(),
  ): Promise<{ outcome: 'PROCESSED' | 'IGNORED' | 'FAILED'; detail: string }> {
    return this.tenantDb.runAs(tenantId, async (tx) => {
      const found = await tx.payment.findFirst({
        where: { tenantId, id: paymentId },
        select: { bookingId: true },
      });
      if (!found) return { outcome: 'IGNORED', detail: 'No such payment' };
      await lockBooking(tx, tenantId, found.bookingId);
      const payment = await tx.payment.findFirstOrThrow({
        where: { tenantId, id: paymentId },
        include: { allocations: true },
      });
      if (payment.status !== 'PENDING') {
        return { outcome: 'IGNORED', detail: `Payment already ${payment.status.toLowerCase()}` };
      }
      if (!outcome.ok) {
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: 'FAILED',
            failureReason: outcome.reason || 'The payment did not go through.',
          },
        });
        await this.audit.record(tx, {
          action: 'payment.failed',
          entityType: 'payment',
          entityId: payment.id,
          tenantId,
          actorUserId: null,
          metadata: { bookingId: payment.bookingId, provider: payment.provider },
        });
        await this.notifier.booking(
          tx,
          tenantId,
          payment.bookingId,
          'payment.failed',
          { amount: moneyText(payment.currency, payment.amount) },
          { occurrence: payment.id },
        );
        return { outcome: 'PROCESSED', detail: 'Payment failed' };
      }
      if (
        outcome.amount === null ||
        !new Decimal(outcome.amount).eq(payment.amount) ||
        (outcome.currency !== null && outcome.currency !== payment.currency)
      ) {
        // Never settle on figures that differ from the record: someone has to look.
        return {
          outcome: 'FAILED',
          detail: `Amount mismatch: gateway ${outcome.amount ?? '?'} ${outcome.currency ?? ''}, record ${payment.amount.toFixed(2)} ${payment.currency}`,
        };
      }
      const position = await loadPosition(tx, tenantId, payment.bookingId);
      if (!position) return { outcome: 'IGNORED', detail: 'No such booking' };
      const parts = payment.allocations.map((row) => ({
        target: row.targetType,
        chargeId: row.chargeId,
        amount: row.amount,
      }));
      // The money has already been taken, so it is recorded even if the booking
      // was paid another way meanwhile; the excess is then there to refund.
      const overpaid = this.misfit(position, parts) !== null;
      const updated = await tx.payment.update({
        where: { id: payment.id },
        data: { status: 'SUCCEEDED', receivedAt: now },
      });
      await this.applySuccess(tx, tenantId, updated, parts, position);
      await this.audit.record(tx, {
        action: 'payment.received',
        entityType: 'payment',
        entityId: payment.id,
        tenantId,
        actorUserId: null,
        metadata: {
          bookingId: payment.bookingId,
          method: payment.method,
          provider: payment.provider,
          amount: payment.amount.toFixed(2),
          overpaid,
        },
      });
      return {
        outcome: 'PROCESSED',
        detail: overpaid ? 'Payment received; overpaid' : 'Payment received',
      };
    });
  }

  // --- Deposits -----------------------------------------------------------------------

  /**
   * Applies part of the deposit held to something the customer owes. This is
   * the moment that part stops being owed back and becomes income.
   */
  async deduct(
    principal: Principal,
    key: string,
    bookingId: string,
    input: DepositDeductInput,
  ): Promise<BookingFinance> {
    await this.idempotency.run<Done>(
      key,
      'deposit.deduct',
      { bookingId, ...input },
      async (tx, tenantId) => {
        await lockBooking(tx, tenantId, bookingId);
        const position = await this.visible(tx, tenantId, principal, bookingId);
        const amount = new Decimal(input.amount);
        const chargeId = input.chargeId ?? null;
        const target = chargeId ? 'CHARGE' : 'BOOKING';
        const currency = position.booking.currency;
        const free = position.deposit.held.minus(position.deposit.refundsInProgress);
        if (amount.gt(free)) {
          throw invalid('amount', `Only ${show(free, currency)} of the deposit is held`);
        }
        const outstanding = outstandingFor(position, target, chargeId);
        if (outstanding === null) throw invalid('chargeId', 'That charge is not on this booking');
        if (amount.gt(outstanding)) {
          throw invalid('amount', `Only ${show(outstanding, currency)} is still owed on that`);
        }
        const movement = await tx.depositMovement.create({
          data: {
            tenantId,
            bookingId,
            type: 'DEDUCTED',
            amount,
            chargeId,
            reason: input.reason,
            createdById: principal.userId,
          },
        });
        await this.ledger.post(tx, tenantId, {
          sourceType: 'DEPOSIT_DEDUCTION',
          sourceId: movement.id,
          bookingId,
          branchId: position.booking.branchId,
          currency,
          description: `Deposit applied, booking ${position.booking.reference}`,
          lines: deductionPosting(
            {
              target,
              chargeType: chargeTypeOf(position, chargeId),
              amount,
              paidBefore: paidFor(position, target, chargeId),
            },
            position.taxFraction,
          ),
        });
        await this.audit.record(tx, {
          action: 'deposit.deducted',
          entityType: 'booking',
          entityId: bookingId,
          metadata: { amount: amount.toFixed(2), chargeId, reason: input.reason },
        });
        return { id: movement.id };
      },
    );
    return this.finance(principal, bookingId);
  }

  // --- Refunds ------------------------------------------------------------------------

  /**
   * Pays money back: part of a payment, or deposit that is still held. A
   * refund of an online payment goes back through the gateway.
   */
  async refund(
    principal: Principal,
    key: string,
    input: RefundCreateInput,
    now = new Date(),
  ): Promise<RefundInfo> {
    const { result, replayed } = await this.idempotency.run<Done & { viaGateway: boolean }>(
      key,
      'refund.create',
      input,
      async (tx, tenantId) => {
        await lockBooking(tx, tenantId, input.bookingId);
        const position = await this.visible(tx, tenantId, principal, input.bookingId);
        const amount = new Decimal(input.amount);
        const chargeId = input.chargeId ?? null;
        const currency = position.booking.currency;

        const payment = input.paymentId
          ? await tx.payment.findFirst({
              where: { tenantId, id: input.paymentId, bookingId: input.bookingId },
              include: {
                allocations: true,
                refunds: { where: { status: { in: ['PENDING', 'SUCCEEDED'] } } },
              },
            })
          : null;
        if (input.paymentId && !payment) {
          throw invalid('paymentId', 'That payment is not on this booking');
        }
        if (payment) {
          if (payment.status !== 'SUCCEEDED') {
            throw wrongStatus('Only a payment that has been received can be refunded.');
          }
          const part = payment.allocations.find(
            (row) => row.targetType === input.targetType && row.chargeId === chargeId,
          );
          if (!part) throw invalid('targetType', 'That payment did not pay for this');
          const already = sum(
            payment.refunds
              .filter((row) => row.targetType === input.targetType && row.chargeId === chargeId)
              .map((row) => row.amount),
          );
          const left = part.amount.minus(already);
          if (amount.gt(left)) {
            throw invalid(
              'amount',
              left.gt(ZERO)
                ? `Only ${show(left, currency)} of that payment is left to refund`
                : 'That part of the payment has already been refunded',
            );
          }
        }
        if (input.targetType === 'DEPOSIT') {
          const free = position.deposit.held.minus(position.deposit.refundsInProgress);
          if (amount.gt(free)) {
            throw invalid('amount', `Only ${show(free, currency)} of the deposit is held`);
          }
        }

        const method = input.method ?? payment?.method ?? 'CASH';
        const viaGateway = method === 'ONLINE';
        if (viaGateway && (payment?.method !== 'ONLINE' || !payment.providerRef)) {
          throw invalid('method', 'Only an online payment can be refunded online');
        }
        if (viaGateway && this.providers.byKey(payment?.provider ?? '') === null) {
          throw providerUnavailable('The gateway that took this payment is not set up any more.');
        }
        const refund = await tx.refund.create({
          data: {
            tenantId,
            bookingId: input.bookingId,
            paymentId: payment?.id ?? null,
            targetType: input.targetType,
            chargeId,
            amount,
            currency,
            method,
            provider: viaGateway ? (payment?.provider ?? 'manual') : 'manual',
            status: 'PENDING',
            reason: input.reason,
            reference: input.reference,
            createdById: principal.userId,
          },
        });
        if (!viaGateway) await this.completeRefund(tx, tenantId, refund.id, position, now);
        await this.audit.record(tx, {
          action: viaGateway ? 'refund.started' : 'refund.paid',
          entityType: 'refund',
          entityId: refund.id,
          metadata: {
            bookingId: input.bookingId,
            paymentId: payment?.id ?? null,
            target: input.targetType,
            method,
            amount: amount.toFixed(2),
            reason: input.reason,
          },
        });
        return { id: refund.id, viaGateway };
      },
      now,
    );

    if (result.viaGateway && !replayed) await this.sendRefund(result.id, now);
    return this.tenantDb.run(async (tx, tenantId) => {
      const row = await tx.refund.findFirstOrThrow({
        where: { tenantId, id: result.id },
        include: refundInclude,
      });
      return toRefund(row, await userNames(tx, [row.createdById]));
    });
  }

  /** Sends a refund to the gateway, outside any transaction, then records the result. */
  private async sendRefund(refundId: string, now: Date): Promise<void> {
    const refund = await this.tenantDb.run((tx, tenantId) =>
      tx.refund.findFirstOrThrow({
        where: { tenantId, id: refundId },
        include: { payment: { select: { provider: true, providerRef: true } } },
      }),
    );
    const provider = this.providers.byKey(refund.provider);
    let outcome: { ok: boolean; providerRef: string | null; reason: string };
    try {
      if (!provider || !refund.payment?.providerRef) throw new Error('no provider');
      outcome = await provider.refund({
        refundId,
        paymentRef: refund.payment.providerRef,
        amount: refund.amount.toFixed(2),
        currency: refund.currency,
      });
    } catch {
      outcome = {
        ok: false,
        providerRef: null,
        reason: 'The payment gateway could not be reached.',
      };
    }
    await this.tenantDb.run(async (tx, tenantId) => {
      await lockBooking(tx, tenantId, refund.bookingId);
      const current = await tx.refund.findFirstOrThrow({ where: { tenantId, id: refundId } });
      if (current.status !== 'PENDING') return;
      if (!outcome.ok) {
        await tx.refund.update({
          where: { id: refundId },
          data: {
            status: 'FAILED',
            processedAt: now,
            failureReason: outcome.reason || 'The gateway refused the refund.',
          },
        });
        await this.audit.record(tx, {
          action: 'refund.failed',
          entityType: 'refund',
          entityId: refundId,
          metadata: { bookingId: refund.bookingId, reason: outcome.reason },
        });
        return;
      }
      const position = await loadPosition(tx, tenantId, refund.bookingId);
      if (!position) return;
      await tx.refund.update({
        where: { id: refundId },
        data: { providerRef: outcome.providerRef },
      });
      await this.completeRefund(tx, tenantId, refundId, position, now);
      await this.audit.record(tx, {
        action: 'refund.paid',
        entityType: 'refund',
        entityId: refundId,
        metadata: { bookingId: refund.bookingId, amount: refund.amount.toFixed(2) },
      });
    });
  }

  /** Marks a refund paid and posts it. `position` must be from before this refund counts. */
  private async completeRefund(
    tx: TenantTx,
    tenantId: string,
    refundId: string,
    position: Position,
    now: Date,
  ): Promise<void> {
    const refund = await tx.refund.update({
      where: { id: refundId },
      data: { status: 'SUCCEEDED', processedAt: now },
    });
    if (refund.targetType === 'DEPOSIT') {
      await tx.depositMovement.create({
        data: {
          tenantId,
          bookingId: refund.bookingId,
          type: 'REFUNDED',
          amount: refund.amount,
          refundId: refund.id,
          reason: refund.reason,
          createdById: refund.createdById,
        },
      });
      await this.notifier.booking(
        tx,
        tenantId,
        refund.bookingId,
        'deposit.refunded',
        { amount: moneyText(refund.currency, refund.amount) },
        { occurrence: refund.id },
      );
    }
    await this.ledger.post(tx, tenantId, {
      sourceType: 'REFUND',
      sourceId: refund.id,
      bookingId: refund.bookingId,
      branchId: position.booking.branchId,
      currency: refund.currency,
      description: `Refund, booking ${position.booking.reference}`,
      lines: refundPosting(
        refund.method,
        {
          target: refund.targetType,
          chargeType: chargeTypeOf(position, refund.chargeId),
          amount: refund.amount,
          paidBefore: paidFor(position, refund.targetType, refund.chargeId),
        },
        position.taxFraction,
      ),
    });
  }

  // --- Receipts -----------------------------------------------------------------------

  /** The numbered acknowledgment of a payment. Made once; asking again returns the same one. */
  /**
   * `asPayer` is for the customer who made the payment asking for their own
   * receipt through the portal, which has already checked that it is theirs.
   */
  receipt(
    principal: Principal,
    paymentId: string,
    now = new Date(),
    options: { asPayer?: boolean } = {},
  ): Promise<ReceiptInfo> {
    return this.tenantDb.run(
      async (tx, tenantId) => {
        const payment = await this.lockedPayment(tx, tenantId, principal, paymentId);
        const existing = await tx.receipt.findFirst({ where: { tenantId, paymentId } });
        if (existing) return toReceipt(existing);
        if (payment.status !== 'SUCCEEDED') {
          throw wrongStatus('A receipt is issued once the payment has been received.');
        }
        if (!options.asPayer && !principal.permissions.has('payments.record')) {
          throw forbidden('You are not allowed to issue receipts.');
        }
        const [tenant, settings, names] = await Promise.all([
          tx.tenant.findUniqueOrThrow({
            where: { id: tenantId },
            select: { name: true, timezone: true },
          }),
          tx.businessSettings.findUnique({ where: { tenantId } }),
          userNames(tx, [payment.recordedById]),
        ]);
        // Numbers run without gaps: the counter moves in this same transaction.
        const counter = await tx.$queryRaw<{ value: number }[]>`
          INSERT INTO tenant_counters (tenant_id, name, value)
          VALUES (${tenantId}::uuid, 'receipt', 1)
          ON CONFLICT (tenant_id, name) DO UPDATE SET value = tenant_counters.value + 1
          RETURNING value`;
        const number = `R-${String(counter[0]?.value ?? 0).padStart(6, '0')}`;
        const timezone = payment.branch.timezone ?? tenant.timezone;
        const bytes = await buildReceiptPdf({
          number,
          business: {
            name: tenant.name,
            legalName: settings?.legalName ?? '',
            address: [
              settings?.addressLine,
              settings?.city,
              settings?.province,
              settings?.postalCode,
            ]
              .filter(Boolean)
              .join(', '),
            taxRegistrationNo: settings?.taxRegistrationNo ?? '',
          },
          issuedAt: spoken(now, timezone),
          receivedAt: spoken(payment.receivedAt ?? now, timezone),
          customer: customerName(payment.customer),
          bookingReference: payment.booking.reference,
          method: PAYMENT_METHOD_LABELS[payment.method],
          reference: payment.reference,
          currency: payment.currency,
          lines: payment.allocations.map((row) => ({
            label: row.charge?.description ?? PAYMENT_TARGET_LABELS[row.targetType],
            amount: row.amount.toFixed(2),
          })),
          total: payment.amount.toFixed(2),
          receivedBy: payment.recordedById ? (names.get(payment.recordedById) ?? '') : '',
        });
        const document = await this.documents.storeGenerated(tx, tenantId, {
          kind: 'RECEIPT',
          bookingId: payment.bookingId,
          fileName: `receipt-${number}.pdf`,
          mimeType: 'application/pdf',
          bytes,
          createdById: principal.userId,
        });
        const receipt = await tx.receipt.create({
          data: { tenantId, paymentId, number, documentId: document.id },
        });
        await this.audit.record(tx, {
          action: 'receipt.issued',
          entityType: 'payment',
          entityId: paymentId,
          metadata: { number, bookingId: payment.bookingId },
        });
        return toReceipt(receipt);
      },
      { timeoutMs: 20_000 },
    );
  }

  // --- Shared steps -------------------------------------------------------------------

  /** A booking's position, if this person may see the booking. */
  private async visible(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    bookingId: string,
  ): Promise<Position> {
    const allowed = await tx.booking.count({
      where: { tenantId, id: bookingId, ...branchScope(principal) },
    });
    const position = allowed > 0 ? await loadPosition(tx, tenantId, bookingId) : null;
    if (!position) throw notFound('booking');
    return position;
  }

  /** Reads a payment this person may see, with its booking locked. */
  private async lockedPayment(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    id: string,
  ): Promise<PaymentRow> {
    const found = await tx.payment.findFirst({
      where: { tenantId, id, ...branchScope(principal) },
      select: { bookingId: true },
    });
    if (!found) throw notFound('payment');
    await lockBooking(tx, tenantId, found.bookingId);
    return tx.payment.findFirstOrThrow({ where: { tenantId, id }, include: paymentInclude });
  }

  /** Decides what a payment is for, and refuses anything beyond what is owed. */
  private partsFor(position: Position, input: PaymentCreateInput): Part[] {
    const currency = position.booking.currency;
    const amount = new Decimal(input.amount);
    if (!input.allocations) {
      const parts = spread(amount, owedOf(position));
      if (!parts) {
        throw invalid(
          'amount',
          position.totalOutstanding.gt(ZERO)
            ? `Only ${show(position.totalOutstanding, currency)} is owed on this booking`
            : 'Nothing is owed on this booking',
        );
      }
      return parts;
    }
    const parts = input.allocations.map((part) => ({
      target: part.targetType,
      chargeId: part.chargeId ?? null,
      amount: new Decimal(part.amount),
    }));
    for (const [index, part] of parts.entries()) {
      const outstanding = outstandingFor(position, part.target, part.chargeId);
      if (outstanding === null) {
        throw invalid(`allocations.${index}.chargeId`, 'That charge is not on this booking');
      }
      if (part.amount.gt(outstanding)) {
        throw invalid(
          `allocations.${index}.amount`,
          outstanding.gt(ZERO)
            ? `Only ${show(outstanding, currency)} is still owed on this`
            : 'Nothing is owed on this',
        );
      }
    }
    return parts;
  }

  /** Says which part no longer fits what is owed, or null when all of them do. */
  private misfit(position: Position, parts: readonly Part[]): string | null {
    const currency = position.booking.currency;
    for (const part of parts) {
      const outstanding = outstandingFor(position, part.target, part.chargeId);
      if (outstanding === null || part.amount.gt(outstanding)) {
        const charge = position.extraCharges.find((each) => each.id === part.chargeId) ?? null;
        return `This payment puts ${show(part.amount, currency)} towards the ${targetName(part.target, charge)}, but only ${show(outstanding ?? ZERO, currency)} is still owed.`;
      }
    }
    return null;
  }

  /**
   * What happens the moment money is known to have arrived: the deposit part
   * is recorded as held, and one balanced entry goes to the ledger.
   * `position` must be from before this payment counts.
   */
  private async applySuccess(
    tx: TenantTx,
    tenantId: string,
    payment: {
      id: string;
      bookingId: string;
      branchId: string;
      method: PaymentInfo['method'];
      currency: string;
      recordedById: string | null;
    },
    parts: readonly Part[],
    position: Position,
  ): Promise<void> {
    const deposit = sum(
      parts.filter((part) => part.target === 'DEPOSIT').map((part) => part.amount),
    );
    if (deposit.gt(ZERO)) {
      await tx.depositMovement.create({
        data: {
          tenantId,
          bookingId: payment.bookingId,
          type: 'COLLECTED',
          amount: deposit,
          paymentId: payment.id,
          createdById: payment.recordedById,
        },
      });
    }
    const postingParts: PostingPart[] = parts.map((part) => ({
      target: part.target,
      chargeType: chargeTypeOf(position, part.chargeId),
      amount: part.amount,
      paidBefore: paidFor(position, part.target, part.chargeId),
    }));
    await this.ledger.post(tx, tenantId, {
      sourceType: 'PAYMENT',
      sourceId: payment.id,
      bookingId: payment.bookingId,
      branchId: payment.branchId,
      currency: payment.currency,
      description: `Payment received, booking ${position.booking.reference}`,
      lines: paymentPosting(payment.method, postingParts, position.taxFraction),
    });
    await this.notifier.booking(
      tx,
      tenantId,
      payment.bookingId,
      'payment.received',
      {
        amount: moneyText(payment.currency, sum(parts.map((part) => part.amount))),
        method: payment.method.toLowerCase().replace(/_/g, ' '),
      },
      { occurrence: payment.id },
    );
  }

  /** For a cancelled booking: what the cancellation terms would give back. */
  private async cancellationTerms(
    tx: TenantTx,
    tenantId: string,
    position: Position,
    now: Date,
  ): Promise<BookingFinance['cancellation']> {
    if (position.booking.status !== 'CANCELLED') return null;
    const items = await tx.bookingItem.findMany({
      where: { tenantId, bookingId: position.booking.id },
      select: { productId: true },
    });
    let percent = 100;
    for (const productId of new Set(items.map((item) => item.productId))) {
      const product = await loadPricedProduct(tx, tenantId, productId);
      if (!product) continue;
      const rules = await loadEffectiveRules(tx, tenantId, product);
      // With several products, the strictest terms apply to the whole booking.
      percent = Math.min(
        percent,
        cancellationRefundPercent(
          rules.cancellationTiers,
          position.booking.startsAt,
          position.booking.closedAt ?? now,
        ),
      );
    }
    const paid = position.charges.paid.gt(ZERO) ? position.charges.paid : ZERO;
    return {
      refundPercent: percent,
      suggestedRefund: paid
        .mul(percent)
        .div(100)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toFixed(2),
    };
  }

  private async detail(
    tx: TenantTx,
    tenantId: string,
    principal: Principal,
    id: string,
  ): Promise<PaymentInfo> {
    const row = await tx.payment.findFirst({
      where: { tenantId, id, ...branchScope(principal) },
      include: paymentInclude,
    });
    if (!row) throw notFound('payment');
    const [info] = await this.toPayments(tx, principal, [row], await tenantTimezone(tx, tenantId));
    if (!info) throw notFound('payment');
    return info;
  }

  private async toPayments(
    tx: TenantTx,
    principal: Principal,
    rows: readonly PaymentRow[],
    timezone: string,
  ): Promise<PaymentInfo[]> {
    const names = await userNames(
      tx,
      rows.flatMap((row) => [row.recordedById, row.verifiedById]),
    );
    const person = (id: string | null) =>
      id ? { id, name: names.get(id) ?? 'Former member' } : null;
    const has = (permission: 'payments.verify' | 'payments.refund' | 'payments.record') =>
      principal.permissions.has(permission);

    return rows.map((row) => {
      const refundedOf = (target: PaymentTarget, chargeId: string | null) =>
        sum(
          row.refunds
            .filter((refund) => refund.targetType === target && refund.chargeId === chargeId)
            .map((refund) => refund.amount),
        );
      const refunded = sum(row.refunds.map((refund) => refund.amount));
      const actions: PaymentAction[] = [];
      if (row.status === 'PENDING' && has('payments.verify')) {
        if (row.method !== 'ONLINE') actions.push('verify', 'reject');
        else if (!row.providerRef) actions.push('reject');
      }
      if (row.status === 'SUCCEEDED') {
        if (has('payments.refund') && refunded.lt(row.amount)) actions.push('refund');
        if (row.receipt || has('payments.record')) actions.push('receipt');
      }
      return {
        id: row.id,
        booking: row.booking,
        customer: { id: row.customer.id, displayName: customerName(row.customer) },
        branch: { id: row.branch.id, name: row.branch.name },
        method: row.method,
        provider: row.provider,
        status: row.status,
        amount: row.amount.toFixed(2),
        refundedAmount: refunded.toFixed(2),
        currency: row.currency,
        reference: row.reference,
        note: row.note,
        failureReason: row.failureReason,
        checkoutUrl: row.status === 'PENDING' ? row.checkoutUrl : null,
        receivedAt: row.receivedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        recordedBy: person(row.recordedById),
        verifiedBy: person(row.verifiedById),
        allocations: row.allocations.map((part) => ({
          id: part.id,
          targetType: part.targetType,
          charge: part.charge,
          amount: part.amount.toFixed(2),
          refunded: refundedOf(part.targetType, part.chargeId).toFixed(2),
        })),
        receipt: row.receipt ? toReceipt(row.receipt) : null,
        timezone: row.branch.timezone ?? timezone,
        actions,
      };
    });
  }
}

const toReceipt = (row: {
  id: string;
  number: string;
  documentId: string;
  createdAt: Date;
}): ReceiptInfo => ({
  id: row.id,
  number: row.number,
  documentId: row.documentId,
  createdAt: row.createdAt.toISOString(),
});

const toRefund = (row: RefundRow, names: Map<string, string>): RefundInfo => ({
  id: row.id,
  booking: row.booking,
  paymentId: row.paymentId,
  targetType: row.targetType,
  charge: row.charge,
  amount: row.amount.toFixed(2),
  currency: row.currency,
  method: row.method,
  status: row.status,
  reason: row.reason,
  reference: row.reference,
  failureReason: row.failureReason,
  createdAt: row.createdAt.toISOString(),
  processedAt: row.processedAt?.toISOString() ?? null,
  createdBy: row.createdById
    ? { id: row.createdById, name: names.get(row.createdById) ?? 'Former member' }
    : null,
});
