import { Decimal } from '@rentflow/database';
import type { PriceBreakdown, RateUnit } from '@rentflow/types';
import { describe, expect, it } from 'vitest';
import {
  NoRateError,
  priceRental,
  type EngineAddOn,
  type EngineRate,
  type EngineRule,
  type PricingInput,
} from './pricing-engine.js';

const d = (value: string | number) => new Decimal(value);
/** A Manila wall-clock time. 1 March 2027 is a Monday. */
const at = (date: string, time = '00:00') => new Date(`${date}T${time}:00+08:00`);

const rate = (unit: RateUnit, amount: number, tiers: [number, number][] = []): EngineRate => ({
  unit,
  amount: d(amount),
  tiers: tiers.map(([fromUnits, value]) => ({ fromUnits, amount: d(value) })),
});

const rule = (
  id: string,
  type: EngineRule['type'],
  percent: number,
  conditions: EngineRule['conditions'] = {},
  priority = 0,
): EngineRule => ({ id, name: id, type, percent: d(percent), conditions, priority });

const addOn = (
  id: string,
  pricingType: EngineAddOn['pricingType'],
  amount: number,
  quantity = 1,
  isMandatory = false,
): EngineAddOn => ({ id, name: id, pricingType, amount: d(amount), quantity, isMandatory });

function input(overrides: Partial<PricingInput>): PricingInput {
  return {
    currency: 'PHP',
    timezone: 'Asia/Manila',
    start: at('2027-03-01', '09:00'),
    end: at('2027-03-01', '12:00'),
    quantity: 1,
    rates: [rate('HOUR', 200)],
    rules: [],
    holidays: new Set(),
    customerTag: null,
    addOns: [],
    discountCode: null,
    tax: { rate: d(0), inclusive: false },
    deposit: { type: 'NONE', value: d(0) },
    ...overrides,
  };
}

const price = (overrides: Partial<PricingInput>) => priceRental(input(overrides)).breakdown;
const partsOf = (b: PriceBreakdown) => b.duration.parts.map((p) => `${p.count} ${p.unit}`);

describe('duration and base amount', () => {
  it('charges whole hours', () => {
    const b = price({});
    expect(b.duration.minutes).toBe(180);
    expect(partsOf(b)).toEqual(['3 HOUR']);
    expect(b.baseRate).toEqual({ unit: 'HOUR', amount: '200.00' });
    expect(b.baseAmount).toBe('600.00');
    expect(b.totalPayable).toBe('600.00');
  });

  it('charges a started unit in full', () => {
    const b = price({ end: at('2027-03-01', '11:30') });
    expect(partsOf(b)).toEqual(['3 HOUR']);
    expect(b.baseAmount).toBe('600.00');
  });

  it('uses a smaller unit for the remainder when that is cheaper', () => {
    const b = price({
      end: at('2027-03-01', '11:30'),
      rates: [rate('HALF_HOUR', 120), rate('HOUR', 200)],
    });
    expect(partsOf(b)).toEqual(['2 HOUR', '1 HALF_HOUR']);
    expect(b.baseAmount).toBe('520.00');
    expect(b.baseRate).toEqual({ unit: 'HALF_HOUR', amount: '120.00' });
  });

  it.each([
    [10, ['1 WEEK', '3 DAY'], '8000.00'],
    [6, ['1 WEEK'], '5000.00'],
    [13, ['2 WEEK'], '10000.00'],
    [4, ['4 DAY'], '4000.00'],
    [7, ['1 WEEK'], '5000.00'],
  ])('splits %i days into weeks and days at the lower of the two ways', (days, parts, base) => {
    const b = price({
      start: at('2027-03-01'),
      end: at(`2027-03-${String(1 + days).padStart(2, '0')}`),
      rates: [rate('DAY', 1000), rate('WEEK', 5000)],
    });
    expect(partsOf(b)).toEqual(parts);
    expect(b.baseAmount).toBe(base);
  });

  it('prices a monthly rental with weeks and days for the remainder', () => {
    const b = price({
      start: at('2027-03-01'),
      end: at('2027-04-15'), // 45 days
      rates: [rate('DAY', 1000), rate('WEEK', 6000), rate('MONTH', 20000)],
    });
    expect(b.duration.minutes).toBe(45 * 1440);
    expect(partsOf(b)).toEqual(['1 MONTH', '2 WEEK', '1 DAY']);
    expect(b.baseAmount).toBe('33000.00');
  });

  it.each([
    [2, '500.00', '1000.00'],
    [3, '450.00', '1350.00'],
    [8, '400.00', '3200.00'],
  ])('applies the tier reached by %i days', (days, unitAmount, base) => {
    const b = price({
      start: at('2027-03-01'),
      end: at(`2027-03-0${1 + days}`),
      rates: [
        rate('DAY', 500, [
          [7, 400],
          [3, 450],
        ]),
      ],
    });
    expect(b.duration.parts[0]?.unitAmount).toBe(unitAmount);
    expect(b.baseAmount).toBe(base);
  });

  it('charges a fixed price whatever the length', () => {
    for (const end of [at('2027-03-01', '10:00'), at('2027-03-09', '10:00')]) {
      const b = price({ end, rates: [rate('FIXED', 2500)] });
      expect(partsOf(b)).toEqual(['1 FIXED']);
      expect(b.baseAmount).toBe('2500.00');
    }
  });

  it('multiplies by quantity', () => {
    expect(price({ quantity: 3 }).baseAmount).toBe('1800.00');
  });

  it('refuses to price without a rate, a positive length, or a whole quantity', () => {
    expect(() => price({ rates: [] })).toThrow(NoRateError);
    expect(() => price({ end: at('2027-03-01', '09:00') })).toThrow(RangeError);
    expect(() => price({ quantity: 0 })).toThrow(RangeError);
    expect(() => price({ quantity: 1.5 })).toThrow(RangeError);
  });
});

describe('time rules', () => {
  it('adds a peak surcharge only for the hours inside the window', () => {
    const b = price({
      start: at('2027-03-01', '15:00'),
      end: at('2027-03-01', '19:00'),
      rules: [rule('peak', 'PEAK', 25, { startTime: '17:00', endTime: '21:00' })],
    });
    expect(b.baseAmount).toBe('800.00');
    expect(b.adjustments).toEqual([
      {
        sourceId: 'peak',
        label: 'peak',
        type: 'PEAK',
        percent: '25.00',
        minutes: 120,
        amount: '100.00',
      },
    ]);
    expect(b.subtotal).toBe('900.00');
  });

  it('gives an off-peak discount on the listed weekdays only', () => {
    const offPeak = rule('off', 'OFF_PEAK', -30, {
      daysOfWeek: [0, 1, 2, 3, 4],
      startTime: '08:00',
      endTime: '12:00',
    });
    const monday = price({ rules: [offPeak] });
    expect(monday.adjustments[0]?.amount).toBe('-180.00');
    expect(monday.subtotal).toBe('420.00');
    const saturday = price({
      start: at('2027-03-06', '09:00'),
      end: at('2027-03-06', '12:00'),
      rules: [offPeak],
    });
    expect(saturday.adjustments).toEqual([]);
  });

  it('prices the weekend share of a rental that runs into the weekend', () => {
    const b = price({
      start: at('2027-03-05', '12:00'), // Friday noon
      end: at('2027-03-07', '12:00'), // Sunday noon
      rates: [rate('DAY', 1000)],
      rules: [rule('weekend', 'WEEKEND', 20)],
    });
    expect(b.baseAmount).toBe('2000.00');
    expect(b.adjustments[0]).toMatchObject({ minutes: 36 * 60, amount: '300.00' });
  });

  it('never adjusts the same moment twice: precedence picks one rule', () => {
    const weekend = { start: at('2027-03-06'), end: at('2027-03-08'), rates: [rate('DAY', 1000)] };
    const holidays = new Set(['2027-03-06']);
    const byType = price({
      ...weekend,
      holidays,
      rules: [rule('weekend', 'WEEKEND', 20), rule('holiday', 'HOLIDAY', 50)],
    });
    expect(byType.adjustments.map((a) => [a.sourceId, a.amount])).toEqual([
      ['holiday', '500.00'],
      ['weekend', '200.00'],
    ]);
    const byPriority = price({
      ...weekend,
      holidays,
      rules: [rule('weekend', 'WEEKEND', 20, {}, 10), rule('holiday', 'HOLIDAY', 50)],
    });
    expect(byPriority.adjustments.map((a) => [a.sourceId, a.amount])).toEqual([
      ['weekend', '400.00'],
    ]);
  });

  it('applies a seasonal rule on its dates, both ends included', () => {
    const season = rule('summer', 'SEASONAL', 10, {
      startDate: '2027-03-02',
      endDate: '2027-03-03',
    });
    const b = price({
      start: at('2027-03-01'),
      end: at('2027-03-05'),
      rates: [rate('DAY', 1000)],
      rules: [season],
    });
    expect(b.adjustments[0]).toMatchObject({ minutes: 2 * 1440, amount: '200.00' });
  });

  it('rounds each adjustment to centavos', () => {
    const b = price({
      rates: [rate('FIXED', 100)],
      rules: [rule('peak', 'PEAK', 10, { startTime: '11:00', endTime: '12:00' })],
    });
    expect(b.adjustments[0]?.amount).toBe('3.33');
    expect(b.subtotal).toBe('103.33');
  });

  it('works out windows in the business timezone, across a clock change', () => {
    // New York moves its clocks forward on Sunday 14 March 2027: a 23-hour day.
    const period = {
      start: new Date('2027-03-14T05:00:00Z'),
      end: new Date('2027-03-15T04:00:00Z'),
    };
    const rules = [rule('weekend', 'WEEKEND', 20)];
    const newYork = price({
      ...period,
      timezone: 'America/New_York',
      rates: [rate('HOUR', 100)],
      rules,
    });
    expect(partsOf(newYork)).toEqual(['23 HOUR']);
    expect(newYork.adjustments[0]).toMatchObject({ minutes: 23 * 60, amount: '460.00' });
    // The same instants in Manila run from Sunday 13:00 to Monday 12:00.
    const manila = price({ ...period, rates: [rate('HOUR', 100)], rules });
    expect(manila.adjustments[0]).toMatchObject({ minutes: 11 * 60, amount: '220.00' });
  });

  it('cannot push the charge below zero', () => {
    const b = price({
      rules: [
        rule('free', 'OFF_PEAK', -100),
        rule('more', 'CUSTOMER', -100, { customerTag: 'x' }),
        rule('long', 'LONG_TERM', -100, { minDurationMinutes: 1 }),
      ],
      customerTag: 'x',
    });
    expect(b.subtotal).toBe('0.00');
    expect(b.discountTotal).toBe('0.00');
    expect(b.totalPayable).toBe('0.00');
  });
});

describe('discounts', () => {
  const month = { start: at('2027-03-01'), end: at('2027-03-31'), rates: [rate('DAY', 1000)] };
  const longTerm = [
    rule('week', 'LONG_TERM', -10, { minDurationMinutes: 7 * 1440 }),
    rule('month', 'LONG_TERM', -20, { minDurationMinutes: 30 * 1440 }),
  ];

  it('applies only the long-term discount for the longest length reached', () => {
    const b = price({ ...month, rules: longTerm });
    expect(b.discounts).toEqual([{ sourceId: 'month', label: 'month', amount: '-6000.00' }]);
    const tenDays = price({ ...month, end: at('2027-03-11'), rules: longTerm });
    expect(tenDays.discounts).toEqual([{ sourceId: 'week', label: 'week', amount: '-1000.00' }]);
    expect(price({ ...month, end: at('2027-03-04'), rules: longTerm }).discounts).toEqual([]);
  });

  it('adds a customer-group discount for a matching group, each on the subtotal', () => {
    const rules = [...longTerm, rule('vip', 'CUSTOMER', -5, { customerTag: 'VIP' })];
    const b = price({ ...month, rules, customerTag: 'vip' });
    expect(b.discounts.map((l) => l.amount)).toEqual(['-6000.00', '-1500.00']);
    expect(b.discountTotal).toBe('-7500.00');
    expect(price({ ...month, rules, customerTag: 'staff' }).discountTotal).toBe('-6000.00');
    expect(price({ ...month, rules }).discountTotal).toBe('-6000.00');
  });

  it('applies a percentage or fixed code and never discounts below zero', () => {
    const code = { id: 'c', code: 'SAVE', minSubtotal: null };
    expect(price({ discountCode: { ...code, type: 'PERCENT', value: d(15) } }).discounts).toEqual([
      { sourceId: 'c', label: 'Code SAVE', amount: '-90.00' },
    ]);
    const capped = price({ discountCode: { ...code, type: 'FIXED', value: d(100000) } });
    expect(capped.discountTotal).toBe('-600.00');
    expect(capped.chargesTotal).toBe('0.00');
  });

  it('leaves out a code whose minimum is not reached and says so', () => {
    const result = priceRental(
      input({
        discountCode: { id: 'c', code: 'BIG', type: 'FIXED', value: d(50), minSubtotal: d(1000) },
      }),
    );
    expect(result.discountCodeBelowMinimum).toBe(true);
    expect(result.breakdown.discounts).toEqual([]);
  });
});

describe('add-ons, fees, tax, and deposit', () => {
  it('prices each kind of add-on and separates mandatory fees', () => {
    const b = price({
      start: at('2027-03-01', '08:00'),
      end: at('2027-03-03', '20:00'), // 2.5 days, 60 hours
      rates: [rate('DAY', 1000)],
      discountCode: { id: 'c', code: 'TEN', type: 'PERCENT', value: d(10), minSubtotal: null },
      addOns: [
        addOn('helmet', 'FLAT', 150, 2),
        addOn('gps', 'PER_DAY', 100),
        addOn('driver', 'PER_HOUR', 50),
        addOn('insurance', 'PERCENT', 5, 3),
        addOn('booking fee', 'FLAT', 75, 1, true),
      ],
    });
    expect(b.baseAmount).toBe('3000.00');
    expect(b.discountTotal).toBe('-300.00');
    expect(b.addOns.map((l) => [l.label, l.quantity, l.amount])).toEqual([
      ['helmet', 2, '300.00'],
      ['gps', 1, '300.00'],
      ['driver', 1, '3000.00'],
      ['insurance', 1, '135.00'],
    ]);
    expect(b.addOnTotal).toBe('3735.00');
    expect(b.serviceFees.map((l) => [l.label, l.amount])).toEqual([['booking fee', '75.00']]);
    expect(b.serviceFeeTotal).toBe('75.00');
    expect(b.tax.taxableAmount).toBe('6510.00');
  });

  it('adds tax on top when prices exclude it', () => {
    const b = price({ rates: [rate('FIXED', 1000)], tax: { rate: d(12), inclusive: false } });
    expect(b.tax).toEqual({
      rate: '12.00',
      inclusive: false,
      taxableAmount: '1000.00',
      amount: '120.00',
    });
    expect(b.chargesTotal).toBe('1120.00');
  });

  it('reports the tax inside the price when prices include it', () => {
    const b = price({ rates: [rate('FIXED', 1120)], tax: { rate: d(12), inclusive: true } });
    expect(b.tax.amount).toBe('120.00');
    expect(b.chargesTotal).toBe('1120.00');
    expect(price({ tax: { rate: d(12), inclusive: true } }).tax.amount).toBe('64.29');
  });

  it('holds a fixed deposit per unit, outside the charges and the tax', () => {
    const b = price({
      quantity: 2,
      tax: { rate: d(12), inclusive: false },
      deposit: { type: 'FIXED', value: d(500) },
    });
    expect(b.tax.taxableAmount).toBe('1200.00');
    expect(b.chargesTotal).toBe('1344.00');
    expect(b.deposit).toBe('1000.00');
    expect(b.totalPayable).toBe('2344.00');
  });

  it('holds a percentage deposit of the charges', () => {
    const b = price({ deposit: { type: 'PERCENT', value: d(50) } });
    expect(b.deposit).toBe('300.00');
    expect(b.totalPayable).toBe('900.00');
  });
});

describe('the breakdown as a whole', () => {
  const everything: Partial<PricingInput> = {
    start: at('2027-03-05', '10:00'),
    end: at('2027-03-16', '13:20'),
    quantity: 3,
    rates: [rate('HOUR', 133.33), rate('DAY', 999.99, [[3, 949.49]]), rate('WEEK', 5555.55)],
    rules: [
      rule('weekend', 'WEEKEND', 17.5),
      rule('peak', 'PEAK', 12.25, { startTime: '17:00', endTime: '22:00' }),
      rule('night', 'OFF_PEAK', -33.33, { startTime: '00:00', endTime: '06:00' }),
      rule('holiday', 'HOLIDAY', 40),
      rule('long', 'LONG_TERM', -7.5, { minDurationMinutes: 7 * 1440 }),
      rule('vip', 'CUSTOMER', -3.3, { customerTag: 'vip' }),
    ],
    holidays: new Set(['2027-03-09']),
    customerTag: 'VIP',
    addOns: [
      addOn('a', 'PER_DAY', 33.33, 2),
      addOn('b', 'PERCENT', 2.5),
      addOn('fee', 'FLAT', 49.99, 1, true),
    ],
    discountCode: { id: 'c', code: 'X', type: 'PERCENT', value: d(4.4), minSubtotal: null },
    tax: { rate: d(12), inclusive: false },
    deposit: { type: 'PERCENT', value: d(30) },
  };

  it('always adds up exactly', () => {
    const cents = (value: string) => Math.round(Number(value) * 100);
    const total = (lines: { amount: string }[]) => lines.reduce((s, l) => s + cents(l.amount), 0);
    for (const inclusive of [true, false]) {
      const b = price({ ...everything, tax: { rate: d(12), inclusive } });
      expect(b.adjustments.length).toBe(4);
      expect(b.discounts.length).toBe(3);
      expect(cents(b.subtotal)).toBe(cents(b.baseAmount) + total(b.adjustments));
      expect(cents(b.discountTotal)).toBe(total(b.discounts));
      expect(cents(b.addOnTotal)).toBe(total(b.addOns));
      expect(cents(b.serviceFeeTotal)).toBe(total(b.serviceFees));
      const taxable =
        cents(b.subtotal) + cents(b.discountTotal) + cents(b.addOnTotal) + cents(b.serviceFeeTotal);
      expect(cents(b.tax.taxableAmount)).toBe(taxable);
      expect(cents(b.chargesTotal)).toBe(inclusive ? taxable : taxable + cents(b.tax.amount));
      expect(cents(b.totalPayable)).toBe(cents(b.chargesTotal) + cents(b.deposit));
    }
  });

  it('is deterministic and does not depend on the order rules and rates arrive in', () => {
    const first = price(everything);
    expect(price(everything)).toEqual(first);
    const shuffled = price({
      ...everything,
      rates: [...(everything.rates ?? [])].reverse(),
      rules: [...(everything.rules ?? [])].reverse(),
    });
    expect(shuffled.totalPayable).toBe(first.totalPayable);
    expect(shuffled.subtotal).toBe(first.subtotal);
    expect(shuffled.discountTotal).toBe(first.discountTotal);
  });

  it('uses no floating point: awkward amounts stay exact', () => {
    expect(price({ rates: [rate('HOUR', 0.1)], quantity: 3 }).baseAmount).toBe('0.90');
    expect(price({ rates: [rate('FIXED', 1.005)] }).baseAmount).toBe('1.01');
  });
});
