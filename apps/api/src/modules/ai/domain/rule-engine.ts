import type { UtilizationRow } from '@rentflow/types';

/** At or above this share of the period booked, a product is in strong demand. */
export const HIGH_UTILIZATION = 70;
/** At or below this share, a product with units to rent is barely used. */
export const LOW_UTILIZATION = 15;
/** A unit with this many work orders in the period keeps breaking. */
export const REPEAT_REPAIRS = 3;

const count = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`;

export interface PricingFinding {
  productId: string;
  productName: string;
  direction: 'raise' | 'lower';
  utilizationPercent: string;
  bookings: number;
  units: number;
  /** Why, in a sentence built only from the figures above. */
  reason: string;
  /** What could be done about it. Advice, never an action. */
  suggestion: string;
}

/**
 * Pricing suggestions from how much each product was used. The rules are fixed
 * and simple on purpose: every suggestion can be checked against the report it
 * came from. Products with nothing to rent are left out.
 */
export function pricingFindings(rows: UtilizationRow[]): PricingFinding[] {
  const findings: PricingFinding[] = [];
  for (const row of rows) {
    if (row.units <= 0) continue;
    const used = Number(row.utilizationPercent);
    if (used >= HIGH_UTILIZATION) {
      findings.push({
        productId: row.productId,
        productName: row.productName,
        direction: 'raise',
        utilizationPercent: row.utilizationPercent,
        bookings: row.bookings,
        units: row.units,
        reason: `${row.productName} was booked ${row.utilizationPercent}% of the time (${count(row.bookings, 'booking')} on ${count(row.units, 'unit')}).`,
        suggestion:
          'Demand is close to what you can supply. Consider a modest rate increase, a peak or weekend rule, or adding units.',
      });
    } else if (used <= LOW_UTILIZATION) {
      findings.push({
        productId: row.productId,
        productName: row.productName,
        direction: 'lower',
        utilizationPercent: row.utilizationPercent,
        bookings: row.bookings,
        units: row.units,
        reason: `${row.productName} was booked ${row.utilizationPercent}% of the time (${count(row.bookings, 'booking')} on ${count(row.units, 'unit')}).`,
        suggestion:
          'It is mostly idle. Consider an off-peak or long-rental discount, a lower rate, or moving units to a busier branch.',
      });
    }
  }
  // The strongest signals first: the busiest to raise, then the idlest to lower.
  return findings.sort((a, b) =>
    a.direction === b.direction
      ? a.direction === 'raise'
        ? Number(b.utilizationPercent) - Number(a.utilizationPercent)
        : Number(a.utilizationPercent) - Number(b.utilizationPercent)
      : a.direction === 'raise'
        ? -1
        : 1,
  );
}

/** The change from one figure to the next, as a signed percentage, or null from nothing. */
export function changePercent(now: number, before: number): string | null {
  if (before === 0) return null;
  const change = ((now - before) / Math.abs(before)) * 100;
  return `${change >= 0 ? '+' : ''}${change.toFixed(1)}%`;
}
