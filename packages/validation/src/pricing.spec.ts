import { describe, expect, it } from 'vitest';
import {
  blackoutSchema,
  discountCodeSchema,
  pricingRuleSchema,
  productRatesSchema,
  quoteSchema,
  rentalRuleValuesSchema,
} from './pricing.js';

const ok = (result: { success: boolean }) => result.success;

describe('pricing schemas', () => {
  it('accepts only calendar dates that exist', () => {
    const range = (startDate: string, endDate = startDate) =>
      ok(blackoutSchema.safeParse({ startDate, endDate }));
    expect(range('2028-02-29')).toBe(true);
    expect(range('2027-02-29')).toBe(false);
    expect(range('2027-02-31')).toBe(false);
    expect(range('2027-13-01')).toBe(false);
    expect(range('2027-3-1')).toBe(false);
    expect(range('2027-03-02', '2027-03-01')).toBe(false);
  });

  it('sorts rate tiers and refuses duplicates and mixed fixed prices', () => {
    const parsed = productRatesSchema.parse({
      rates: [
        {
          unit: 'DAY',
          amount: '10',
          tiers: [
            { fromUnits: 7, amount: '8' },
            { fromUnits: 3, amount: '9' },
          ],
        },
      ],
    });
    expect(parsed.rates[0]?.tiers.map((tier) => tier.fromUnits)).toEqual([3, 7]);
    expect(parsed.rates[0]).toMatchObject({ variantId: null, branchId: null });
    const rates = (...units: string[]) =>
      ok(productRatesSchema.safeParse({ rates: units.map((unit) => ({ unit, amount: '1' })) }));
    expect(rates('HOUR', 'DAY', 'WEEK')).toBe(true);
    expect(rates('DAY', 'DAY')).toBe(false);
    expect(rates('FIXED', 'DAY')).toBe(false);
    expect(rates('FIXED')).toBe(true);
  });

  it('keeps only the conditions a rule type reads', () => {
    const rule = (type: string, conditions: object, adjustmentPercent = '10') =>
      pricingRuleSchema.parse({ name: 'Rule', type, conditions, adjustmentPercent });
    const all = {
      daysOfWeek: [1],
      startTime: '08:00',
      endTime: '24:00',
      startDate: '2027-01-01',
      endDate: '2027-01-02',
      customerTag: 'vip',
      minDurationMinutes: 60,
    };
    expect(rule('PEAK', all).conditions).toEqual({
      daysOfWeek: [1],
      startTime: '08:00',
      endTime: '24:00',
    });
    expect(rule('WEEKEND', {}).conditions).toEqual({ daysOfWeek: [5, 6] });
    expect(rule('HOLIDAY', all).conditions).toEqual({});
    expect(rule('SEASONAL', all).conditions).toEqual({
      startDate: '2027-01-01',
      endDate: '2027-01-02',
    });
    expect(rule('CUSTOMER', all, '-5').conditions).toEqual({ customerTag: 'vip' });
    expect(rule('LONG_TERM', all, '-5').conditions).toEqual({ minDurationMinutes: 60 });
  });

  it('bounds percentages', () => {
    const percent = (adjustmentPercent: string) =>
      ok(pricingRuleSchema.safeParse({ name: 'Rule', type: 'WEEKEND', adjustmentPercent }));
    expect(['-100', '-0.01', '12.5', '1000'].map(percent)).toEqual([true, true, true, true]);
    expect(['0', '0.00', '-100.01', '1000.01', '1.234', 'ten', ''].map(percent)).toEqual(
      Array(7).fill(false),
    );
  });

  it('normalises discount codes to upper case', () => {
    const parsed = discountCodeSchema.parse({ code: ' summer-27 ', type: 'FIXED', value: '50' });
    expect(parsed.code).toBe('SUMMER-27');
    expect(ok(discountCodeSchema.safeParse({ code: 'ab', type: 'FIXED', value: '50' }))).toBe(
      false,
    );
    expect(ok(discountCodeSchema.safeParse({ code: 'a b c', type: 'FIXED', value: '50' }))).toBe(
      false,
    );
  });

  it('leaves unset rental rules as null so they inherit', () => {
    const parsed = rentalRuleValuesSchema.parse({ cleaningMinutes: 0 });
    expect(parsed.cleaningMinutes).toBe(0);
    expect(parsed.minDurationMinutes).toBeNull();
    expect(parsed.cancellationTiers).toBeNull();
    expect(Object.keys(parsed)).toHaveLength(17);
  });

  it('requires a quote to end after it starts and carry an offset', () => {
    const base = {
      productId: '01900000-0000-7000-8000-000000000001',
      branchId: '01900000-0000-7000-8000-000000000002',
    };
    const quote = (start: string, end: string) =>
      ok(quoteSchema.safeParse({ ...base, start, end }));
    expect(quote('2027-03-01T09:00:00+08:00', '2027-03-01T10:00:00+08:00')).toBe(true);
    expect(quote('2027-03-01T01:00:00Z', '2027-03-01T10:00:00+08:00')).toBe(true);
    expect(quote('2027-03-01T10:00:00+08:00', '2027-03-01T10:00:00+08:00')).toBe(false);
    expect(quote('2027-03-01T09:00:00', '2027-03-01T10:00:00')).toBe(false);
    expect(
      quoteSchema.parse({
        ...base,
        start: '2027-03-01T01:00:00Z',
        end: '2027-03-01T02:00:00Z',
        discountCode: ' ',
      }).discountCode,
    ).toBeNull();
  });
});
