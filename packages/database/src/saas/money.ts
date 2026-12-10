import type { BillingInterval } from '@rentflow/types';
import { Prisma } from '../generated/client.js';

export type Decimal = Prisma.Decimal;
export const Decimal = Prisma.Decimal;

export const ZERO = new Decimal(0);

/** Rounds to centavos, half up — the rounding people expect on an invoice. */
export const roundMoney = (value: Decimal): Decimal =>
  value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

/** "1999.00" — the wire format for every amount. */
export const formatMoney = (value: Decimal | null): string | null =>
  value === null ? null : roundMoney(value).toFixed(2);

export const money = (value: Decimal): string => roundMoney(value).toFixed(2);

/** Tax on a subtotal at a percentage rate. */
export function taxOn(subtotal: Decimal, ratePercent: Decimal): Decimal {
  return roundMoney(subtotal.mul(ratePercent).div(100));
}

/**
 * Adds one billing interval in UTC. The day of month is kept where possible and
 * clamped to the end of shorter months (31 Jan + 1 month = 28 or 29 Feb).
 */
export function addInterval(from: Date, interval: BillingInterval): Date {
  const months = interval === 'ANNUAL' ? 12 : 1;
  const result = new Date(from);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

export const addDays = (from: Date, days: number): Date =>
  new Date(from.getTime() + days * 24 * 60 * 60 * 1000);

/**
 * Credit for the unused part of a paid period: paid × remaining ÷ length.
 * Zero when the period is over or the inputs make no sense.
 */
export function unusedCredit(
  paid: Decimal,
  periodStart: Date,
  periodEnd: Date,
  now: Date,
): Decimal {
  const length = periodEnd.getTime() - periodStart.getTime();
  const remaining = periodEnd.getTime() - Math.max(now.getTime(), periodStart.getTime());
  if (length <= 0 || remaining <= 0 || paid.lte(0)) return ZERO;
  return roundMoney(paid.mul(remaining).div(length));
}
