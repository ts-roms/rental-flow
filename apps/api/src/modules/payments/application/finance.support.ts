import { Decimal, ZERO, type Prisma } from '@rentflow/database';
import type {
  BalanceLine,
  BookingStatus,
  PaymentTarget,
  RentalChargeStatus,
  RentalChargeType,
} from '@rentflow/types';
import type { TenantTx } from '../../../common/database/tenant-db.service.js';
import { taxFraction, type Owed } from '../domain/posting.js';

/** Bookings that ended without a rental: nothing more is owed on them. */
const CLOSED_UNRENTED: readonly BookingStatus[] = ['CANCELLED', 'REJECTED', 'EXPIRED', 'NO_SHOW'];
/** Bookings whose deposit is still to be collected if it has not been. */
const DEPOSIT_DUE: readonly BookingStatus[] = ['PENDING', 'CONFIRMED', 'CHECKED_OUT'];

const sum = (values: readonly Decimal[]): Decimal =>
  values.reduce((total, value) => total.plus(value), ZERO);
const positive = (value: Decimal): Decimal => (value.gt(ZERO) ? value : ZERO);

export interface ChargePosition {
  id: string;
  type: RentalChargeType;
  description: string;
  status: RentalChargeStatus;
  due: Decimal;
  paid: Decimal;
  outstanding: Decimal;
}

/** Where a booking's money stands. Every figure comes from the records. */
export interface Position {
  booking: {
    id: string;
    reference: string;
    status: BookingStatus;
    branchId: string;
    customerId: string;
    currency: string;
    startsAt: Date;
    closedAt: Date | null;
  };
  /** The share of the rental charges that is tax. */
  taxFraction: Decimal;
  charges: { due: Decimal; paid: Decimal; outstanding: Decimal };
  deposit: {
    required: Decimal;
    collected: Decimal;
    deducted: Decimal;
    refunded: Decimal;
    held: Decimal;
    /** Refunds of the deposit that have started but not finished. */
    refundsInProgress: Decimal;
    outstanding: Decimal;
  };
  extraCharges: ChargePosition[];
  pendingPayments: Decimal;
  totalDue: Decimal;
  totalPaid: Decimal;
  totalOutstanding: Decimal;
}

/** The tax inside a booking's rental charges, read from its price snapshots. */
function taxTotal(items: readonly { pricingSnapshot: Prisma.JsonValue }[]): Decimal {
  let total = ZERO;
  for (const item of items) {
    const snapshot = item.pricingSnapshot as {
      quote?: { breakdown?: { tax?: { amount?: unknown } } };
    } | null;
    const amount = snapshot?.quote?.breakdown?.tax?.amount;
    if (typeof amount === 'string' || typeof amount === 'number') {
      try {
        total = total.plus(new Decimal(amount));
      } catch {
        // A snapshot without a readable tax amount carries no tax.
      }
    }
  }
  return total;
}

/**
 * Works out what a booking owes and what has been paid. Call it with the
 * booking locked when the answer decides whether money may move.
 */
export async function loadPosition(
  tx: TenantTx,
  tenantId: string,
  bookingId: string,
): Promise<Position | null> {
  const booking = await tx.booking.findFirst({
    where: { tenantId, id: bookingId },
    select: {
      id: true,
      reference: true,
      status: true,
      branchId: true,
      customerId: true,
      currency: true,
      startsAt: true,
      closedAt: true,
      rentalCharges: true,
      depositAmount: true,
      items: { select: { pricingSnapshot: true } },
    },
  });
  if (!booking) return null;

  const [allocations, pending, movements, refunds, charges] = await Promise.all([
    tx.paymentAllocation.findMany({
      where: { tenantId, payment: { bookingId, status: 'SUCCEEDED' } },
      select: { targetType: true, chargeId: true, amount: true },
    }),
    tx.payment.aggregate({
      where: { tenantId, bookingId, status: 'PENDING' },
      _sum: { amount: true },
    }),
    tx.depositMovement.findMany({
      where: { tenantId, bookingId },
      select: { type: true, chargeId: true, amount: true },
    }),
    tx.refund.findMany({
      where: { tenantId, bookingId, status: { in: ['SUCCEEDED', 'PENDING'] } },
      select: { targetType: true, chargeId: true, amount: true, status: true },
    }),
    tx.rentalCharge.findMany({
      where: { tenantId, rental: { bookingId } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, type: true, description: true, status: true, amount: true },
    }),
  ]);

  /** Payments and deposit deductions, less refunds that went through. */
  const paidTo = (target: 'BOOKING' | 'CHARGE', chargeId: string | null): Decimal =>
    sum(
      allocations
        .filter((row) => row.targetType === target && row.chargeId === chargeId)
        .map((row) => row.amount),
    )
      .plus(
        sum(
          movements
            .filter((row) => row.type === 'DEDUCTED' && row.chargeId === chargeId)
            .map((row) => row.amount),
        ),
      )
      .minus(
        sum(
          refunds
            .filter(
              (row) =>
                row.status === 'SUCCEEDED' &&
                row.targetType === target &&
                row.chargeId === chargeId,
            )
            .map((row) => row.amount),
        ),
      );

  const ofType = (type: string) =>
    sum(movements.filter((row) => row.type === type).map((row) => row.amount));
  const collected = ofType('COLLECTED');
  const deducted = ofType('DEDUCTED');
  const refunded = ofType('REFUNDED');
  const held = collected.minus(deducted).minus(refunded);
  const refundsInProgress = sum(
    refunds
      .filter((row) => row.status === 'PENDING' && row.targetType === 'DEPOSIT')
      .map((row) => row.amount),
  );

  const closed = CLOSED_UNRENTED.includes(booking.status);
  const chargesPaid = paidTo('BOOKING', null);
  // Once a booking is closed without a rental, what was paid and kept is all that is due.
  const chargesDue = closed ? positive(chargesPaid) : booking.rentalCharges;
  const depositOutstanding = DEPOSIT_DUE.includes(booking.status)
    ? positive(booking.depositAmount.minus(collected).plus(refunded))
    : ZERO;

  const extraCharges: ChargePosition[] = charges.map((charge) => {
    const paid = paidTo('CHARGE', charge.id);
    const due = charge.status === 'PENDING' ? charge.amount : positive(paid);
    return {
      id: charge.id,
      type: charge.type,
      description: charge.description,
      status: charge.status,
      due,
      paid,
      outstanding: positive(due.minus(paid)),
    };
  });

  const chargesOutstanding = positive(chargesDue.minus(chargesPaid));
  const extraDue = sum(extraCharges.map((charge) => charge.due));
  const extraPaid = sum(extraCharges.map((charge) => charge.paid));
  const extraOutstanding = sum(extraCharges.map((charge) => charge.outstanding));

  return {
    booking: {
      id: booking.id,
      reference: booking.reference,
      status: booking.status,
      branchId: booking.branchId,
      customerId: booking.customerId,
      currency: booking.currency,
      startsAt: booking.startsAt,
      closedAt: booking.closedAt,
    },
    taxFraction: taxFraction(booking.rentalCharges, taxTotal(booking.items)),
    charges: { due: chargesDue, paid: chargesPaid, outstanding: chargesOutstanding },
    deposit: {
      required: booking.depositAmount,
      collected,
      deducted,
      refunded,
      held,
      refundsInProgress,
      outstanding: depositOutstanding,
    },
    extraCharges,
    pendingPayments: pending._sum.amount ?? ZERO,
    totalDue: chargesDue.plus(extraDue),
    totalPaid: chargesPaid.plus(extraPaid),
    totalOutstanding: chargesOutstanding.plus(depositOutstanding).plus(extraOutstanding),
  };
}

/** What can still be paid, in the order money is applied by default. */
export function owedOf(position: Position): Owed[] {
  return [
    { target: 'BOOKING', chargeId: null, outstanding: position.charges.outstanding },
    { target: 'DEPOSIT', chargeId: null, outstanding: position.deposit.outstanding },
    ...position.extraCharges.map((charge) => ({
      target: 'CHARGE' as const,
      chargeId: charge.id,
      outstanding: charge.outstanding,
    })),
  ];
}

/** What is still owed on one target. */
export function outstandingFor(
  position: Position,
  target: PaymentTarget,
  chargeId: string | null,
): Decimal | null {
  if (target === 'BOOKING') return position.charges.outstanding;
  if (target === 'DEPOSIT') return position.deposit.outstanding;
  return position.extraCharges.find((charge) => charge.id === chargeId)?.outstanding ?? null;
}

/** Net paid towards one target so far: the base for splitting out tax. */
export function paidFor(
  position: Position,
  target: PaymentTarget,
  chargeId: string | null,
): Decimal {
  if (target === 'BOOKING') return position.charges.paid;
  if (target === 'DEPOSIT') return position.deposit.held;
  return position.extraCharges.find((charge) => charge.id === chargeId)?.paid ?? ZERO;
}

export const chargeTypeOf = (
  position: Position,
  chargeId: string | null,
): RentalChargeType | null =>
  position.extraCharges.find((charge) => charge.id === chargeId)?.type ?? null;

export const toBalanceLine = (line: {
  due: Decimal;
  paid: Decimal;
  outstanding: Decimal;
}): BalanceLine => ({
  due: line.due.toFixed(2),
  paid: line.paid.toFixed(2),
  outstanding: line.outstanding.toFixed(2),
});

/** True when anything has been paid towards, or deducted for, this extra charge. */
export async function chargeHasMoney(
  tx: TenantTx,
  tenantId: string,
  chargeId: string,
): Promise<boolean> {
  const [paid, pending, deducted] = await Promise.all([
    tx.paymentAllocation.count({
      where: { tenantId, chargeId, payment: { status: { in: ['SUCCEEDED', 'PENDING'] } } },
    }),
    tx.refund.count({ where: { tenantId, chargeId, status: 'PENDING' } }),
    tx.depositMovement.count({ where: { tenantId, chargeId } }),
  ]);
  return paid + pending + deducted > 0;
}

/** What the hand-over payment rule still asks for. Empty when it is met. */
export function handoverShortfall(
  position: Position,
  policy: 'NONE' | 'DEPOSIT' | 'FULL',
  money: (amount: Decimal) => string,
): string[] {
  const problems: string[] = [];
  if (policy === 'NONE') return problems;
  if (policy === 'FULL' && position.charges.outstanding.gt(ZERO)) {
    problems.push(
      `${money(position.charges.outstanding)} of the rental charges has not been paid.`,
    );
  }
  if (position.deposit.outstanding.gt(ZERO)) {
    problems.push(
      `${money(position.deposit.outstanding)} of the security deposit has not been collected.`,
    );
  }
  return problems;
}
