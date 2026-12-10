import { Decimal, ZERO } from '@rentflow/database';
import type {
  LedgerAccountKey,
  PaymentMethod,
  PaymentTarget,
  RentalChargeType,
} from '@rentflow/types';

const round = (value: Decimal): Decimal => value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

/** Where money of each kind sits until it reaches the bank. */
export const CASH_ACCOUNT: Record<PaymentMethod, LedgerAccountKey> = {
  CASH: 'CASH',
  BANK_TRANSFER: 'BANK',
  E_WALLET: 'BANK',
  CARD_TERMINAL: 'CARD_CLEARING',
  ONLINE: 'GATEWAY_CLEARING',
};

const CHARGE_ACCOUNT: Record<RentalChargeType, LedgerAccountKey> = {
  EXTENSION: 'RENTAL_REVENUE',
  LATE_FEE: 'LATE_FEES',
  DAMAGE: 'DAMAGE_RECOVERIES',
  MISSING_ITEM: 'DAMAGE_RECOVERIES',
  SERVICE: 'SERVICE_REVENUE',
};

/** Rental charges and extensions carry the booking's tax; penalties and recoveries do not. */
const isTaxed = (target: PaymentTarget, chargeType: RentalChargeType | null): boolean =>
  target === 'BOOKING' || chargeType === 'EXTENSION';

export interface PostingLine {
  account: LedgerAccountKey;
  debit: Decimal;
  credit: Decimal;
}

/** One thing money is applied to, with what is needed to split out its tax. */
export interface PostingPart {
  target: PaymentTarget;
  chargeType: RentalChargeType | null;
  amount: Decimal;
  /** Net paid towards this same target before this posting. */
  paidBefore: Decimal;
}

/**
 * The share of a booking's rental charges that is tax, as a fraction.
 * Zero when the booking carries no tax or no charges.
 */
export function taxFraction(rentalCharges: Decimal, taxTotal: Decimal): Decimal {
  if (rentalCharges.lte(ZERO) || taxTotal.lte(ZERO)) return ZERO;
  return taxTotal.div(rentalCharges);
}

/**
 * The tax inside `amount`, given what was already paid to the same target.
 *
 * Worked out on the running total, not on each amount alone, so that however
 * a bill is split across payments and refunds the tax recognised always equals
 * the tax on the net amount paid, to the centavo.
 */
export function taxPortion(
  fraction: Decimal,
  paidBefore: Decimal,
  amount: Decimal,
  direction: 1 | -1,
): Decimal {
  if (fraction.isZero()) return ZERO;
  const after = paidBefore.plus(amount.mul(direction));
  return round(after.mul(fraction))
    .minus(round(paidBefore.mul(fraction)))
    .mul(direction);
}

/** Adds lines for the same account together and drops empty ones. */
export function tidy(lines: readonly PostingLine[]): PostingLine[] {
  const byAccount = new Map<LedgerAccountKey, Decimal>();
  for (const line of lines) {
    const net = line.debit.minus(line.credit);
    byAccount.set(line.account, (byAccount.get(line.account) ?? ZERO).plus(net));
  }
  return [...byAccount.entries()]
    .filter(([, net]) => !net.isZero())
    .map(([account, net]) => ({
      account,
      debit: net.gt(ZERO) ? net : ZERO,
      credit: net.lt(ZERO) ? net.neg() : ZERO,
    }));
}

export const isBalanced = (lines: readonly PostingLine[]): boolean =>
  lines.reduce((sum, line) => sum.plus(line.debit).minus(line.credit), ZERO).isZero();

const debit = (account: LedgerAccountKey, amount: Decimal): PostingLine => ({
  account,
  debit: amount,
  credit: ZERO,
});
const credit = (account: LedgerAccountKey, amount: Decimal): PostingLine => ({
  account,
  debit: ZERO,
  credit: amount,
});

/** The income side of money applied to something: revenue, and the tax inside it. */
function earned(part: PostingPart, fraction: Decimal, direction: 1 | -1): PostingLine[] {
  if (part.target === 'DEPOSIT') {
    // A deposit is owed back to the customer. It is never income.
    return [
      direction === 1 ? credit('DEPOSITS_HELD', part.amount) : debit('DEPOSITS_HELD', part.amount),
    ];
  }
  const account = part.chargeType ? CHARGE_ACCOUNT[part.chargeType] : 'RENTAL_REVENUE';
  const tax = isTaxed(part.target, part.chargeType)
    ? taxPortion(fraction, part.paidBefore, part.amount, direction)
    : ZERO;
  const net = part.amount.minus(tax);
  return direction === 1
    ? [credit(account, net), credit('TAX_PAYABLE', tax)]
    : [debit(account, net), debit('TAX_PAYABLE', tax)];
}

/** Money received: cash in, against income, tax collected, and deposits held. */
export function paymentPosting(
  method: PaymentMethod,
  parts: readonly PostingPart[],
  fraction: Decimal,
): PostingLine[] {
  const total = parts.reduce((sum, part) => sum.plus(part.amount), ZERO);
  return tidy([
    debit(CASH_ACCOUNT[method], total),
    ...parts.flatMap((part) => earned(part, fraction, 1)),
  ]);
}

/** Money paid back: the reverse of what the payment recognised. */
export function refundPosting(
  method: PaymentMethod,
  part: PostingPart,
  fraction: Decimal,
): PostingLine[] {
  return tidy([...earned(part, fraction, -1), credit(CASH_ACCOUNT[method], part.amount)]);
}

/**
 * A deposit applied to something the customer owes. No cash moves: the
 * liability shrinks and the amount becomes income. This is the only way a
 * deposit ever reaches a revenue account.
 */
export function deductionPosting(
  part: Omit<PostingPart, 'target'> & { target: 'BOOKING' | 'CHARGE' },
  fraction: Decimal,
): PostingLine[] {
  return tidy([debit('DEPOSITS_HELD', part.amount), ...earned(part, fraction, 1)]);
}

export interface Owed {
  target: PaymentTarget;
  chargeId: string | null;
  outstanding: Decimal;
}

/**
 * Spreads an amount over what is owed, in the order given. Returns null when
 * the amount is more than everything owed: overpayments are not accepted.
 */
export function spread(
  amount: Decimal,
  owed: readonly Owed[],
): { target: PaymentTarget; chargeId: string | null; amount: Decimal }[] | null {
  let left = amount;
  const parts: { target: PaymentTarget; chargeId: string | null; amount: Decimal }[] = [];
  for (const item of owed) {
    if (left.lte(ZERO)) break;
    const take = Decimal.min(left, item.outstanding);
    if (take.lte(ZERO)) continue;
    parts.push({ target: item.target, chargeId: item.chargeId, amount: take });
    left = left.minus(take);
  }
  return left.gt(ZERO) ? null : parts;
}
