import {
  Decimal,
  addInterval,
  effectiveLimits,
  money,
  monthlyEquivalent,
  roundMoney,
  taxOn,
  unusedCredit,
} from '@rentflow/database';
import { describe, expect, it } from 'vitest';

const d = (value: string) => new Decimal(value);
const utc = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('billing arithmetic', () => {
  it('never loses centavos the way floating point does', () => {
    expect(money(d('0.1').add(d('0.2')))).toBe('0.30');
    expect(money(d('1999.00').mul(3))).toBe('5997.00');
  });

  it('rounds half up to two places', () => {
    expect(money(roundMoney(d('10.005')))).toBe('10.01');
    expect(money(roundMoney(d('10.004')))).toBe('10.00');
  });

  it('computes tax on a subtotal', () => {
    expect(money(taxOn(d('1999.00'), d('12')))).toBe('239.88');
    expect(money(taxOn(d('999.00'), d('12')))).toBe('119.88');
    expect(money(taxOn(d('3999.00'), d('0')))).toBe('0.00');
  });

  it('adds a month, clamping to the end of shorter months', () => {
    expect(addInterval(utc('2027-01-15'), 'MONTHLY')).toEqual(utc('2027-02-15'));
    expect(addInterval(utc('2027-01-31'), 'MONTHLY')).toEqual(utc('2027-02-28'));
    expect(addInterval(utc('2028-01-31'), 'MONTHLY')).toEqual(utc('2028-02-29'));
    expect(addInterval(utc('2027-12-31'), 'MONTHLY')).toEqual(utc('2028-01-31'));
  });

  it('adds a year, including from a leap day', () => {
    expect(addInterval(utc('2027-03-10'), 'ANNUAL')).toEqual(utc('2028-03-10'));
    expect(addInterval(utc('2028-02-29'), 'ANNUAL')).toEqual(utc('2029-02-28'));
  });

  it('credits the unused share of a paid period', () => {
    const start = utc('2027-01-01');
    const end = utc('2027-01-31');
    expect(money(unusedCredit(d('3000.00'), start, end, utc('2027-01-16')))).toBe('1500.00');
    expect(money(unusedCredit(d('3000.00'), start, end, start))).toBe('3000.00');
    // Never more than was paid, even if "now" is before the period.
    expect(money(unusedCredit(d('3000.00'), start, end, utc('2026-12-01')))).toBe('3000.00');
    expect(money(unusedCredit(d('3000.00'), start, end, end))).toBe('0.00');
    expect(money(unusedCredit(d('3000.00'), start, end, utc('2027-03-01')))).toBe('0.00');
    expect(money(unusedCredit(d('0'), start, end, utc('2027-01-16')))).toBe('0.00');
  });

  it('compares plans across intervals by their monthly price', () => {
    const plan = { monthlyPrice: d('1999.00'), annualPrice: d('19990.00') };
    expect(money(monthlyEquivalent(plan, 'MONTHLY')!)).toBe('1999.00');
    expect(money(monthlyEquivalent(plan, 'ANNUAL')!)).toBe('1665.83');
    expect(monthlyEquivalent({ monthlyPrice: null, annualPrice: null }, 'MONTHLY')).toBeNull();
  });

  it('adds extras to limits and leaves unlimited as unlimited', () => {
    const base = { extraUsers: 2, extraBranches: 1, extraStorageMb: 500 };
    expect(
      effectiveLimits({
        ...base,
        plan: {
          maxUsers: 3,
          maxBranches: 1,
          maxStorageMb: 1024,
          maxBookingsPerMonth: 200,
          maxBusinessTypes: 1,
        },
      }),
    ).toEqual({
      maxUsers: 5,
      maxBranches: 2,
      maxStorageMb: 1524,
      maxBookingsPerMonth: 200,
      maxBusinessTypes: 1,
    });
    expect(
      effectiveLimits({
        ...base,
        plan: {
          maxUsers: null,
          maxBranches: null,
          maxStorageMb: null,
          maxBookingsPerMonth: null,
          maxBusinessTypes: null,
        },
      }),
    ).toEqual({
      maxUsers: null,
      maxBranches: null,
      maxStorageMb: null,
      maxBookingsPerMonth: null,
      maxBusinessTypes: null,
    });
  });
});
