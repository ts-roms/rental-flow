import {
  DEFAULT_RENTAL_RULES,
  type BusinessHours,
  type EffectiveRentalRules,
} from '@rentflow/types';
import { describe, expect, it } from 'vitest';
import {
  blockedWindow,
  cancellationRefundPercent,
  checkPeriod,
  lateFee,
  resolveRentalRules,
  type PeriodCheckInput,
} from './rental-rules.js';

const at = (date: string, time = '00:00') => new Date(`${date}T${time}:00+08:00`);
const open = { open: '09:00', close: '18:00' };
const businessHours: BusinessHours = {
  mon: open,
  tue: open,
  wed: open,
  thu: open,
  fri: open,
  sat: open,
  sun: null,
};

function check(overrides: Partial<PeriodCheckInput> & { set?: Partial<EffectiveRentalRules> }) {
  const { set, ...rest } = overrides;
  return checkPeriod({
    rules: { ...DEFAULT_RENTAL_RULES, ...set },
    start: at('2027-03-01', '10:00'), // a Monday
    end: at('2027-03-01', '12:00'),
    now: at('2027-02-20', '08:00'),
    timezone: 'Asia/Manila',
    businessHours,
    holidays: new Set(),
    blackouts: [],
    ...rest,
  }).map((issue) => issue.code);
}

describe('resolveRentalRules', () => {
  it('falls back to the defaults', () => {
    expect(resolveRentalRules([])).toEqual(DEFAULT_RENTAL_RULES);
    expect(resolveRentalRules([null, undefined, {}])).toEqual(DEFAULT_RENTAL_RULES);
  });

  it('takes each field from the most specific set that has it', () => {
    const product = { minDurationMinutes: 120, cleaningMinutes: null, extensionAllowed: false };
    const category = {
      minDurationMinutes: 60,
      cleaningMinutes: 30,
      depositType: 'FIXED' as const,
      depositValue: '500.00',
    };
    const business = { cleaningMinutes: 10, maxAdvanceDays: 90, withinBusinessHours: true };
    expect(resolveRentalRules([product, category, business])).toEqual({
      ...DEFAULT_RENTAL_RULES,
      minDurationMinutes: 120,
      cleaningMinutes: 30,
      depositType: 'FIXED',
      depositValue: '500.00',
      maxAdvanceDays: 90,
      withinBusinessHours: true,
      extensionAllowed: false,
    });
  });

  it('keeps a false or zero that a specific set chose', () => {
    const resolved = resolveRentalRules([
      { withinBusinessHours: false, minLeadMinutes: 0 },
      { withinBusinessHours: true, minLeadMinutes: 60 },
    ]);
    expect(resolved.withinBusinessHours).toBe(false);
    expect(resolved.minLeadMinutes).toBe(0);
  });

  it('sorts cancellation tiers from the earliest notice down', () => {
    const tiers = [
      { hoursBefore: 24, refundPercent: 50 },
      { hoursBefore: 72, refundPercent: 100 },
    ];
    expect(
      resolveRentalRules([{ cancellationTiers: tiers }]).cancellationTiers.map(
        (t) => t.hoursBefore,
      ),
    ).toEqual([72, 24]);
  });
});

describe('checkPeriod', () => {
  it('accepts a period that breaks no rule', () => {
    expect(check({})).toEqual([]);
    expect(
      check({
        set: {
          withinBusinessHours: true,
          minDurationMinutes: 120,
          maxDurationMinutes: 120,
          durationStepMinutes: 60,
        },
      }),
    ).toEqual([]);
  });

  it('rejects an end that is not after the start', () => {
    expect(check({ end: at('2027-03-01', '10:00') })).toEqual(['END_BEFORE_START']);
    expect(check({ end: at('2027-03-01', '09:00') })).toEqual(['END_BEFORE_START']);
  });

  it('enforces the shortest, longest, and step lengths', () => {
    expect(check({ set: { minDurationMinutes: 180 } })).toEqual(['TOO_SHORT']);
    expect(check({ set: { maxDurationMinutes: 60 } })).toEqual(['TOO_LONG']);
    expect(check({ end: at('2027-03-01', '11:45') })).toEqual(['NOT_ON_STEP']);
    expect(check({ end: at('2027-03-01', '11:45'), set: { durationStepMinutes: 15 } })).toEqual([]);
  });

  it('enforces notice and the booking horizon', () => {
    expect(check({ now: at('2027-03-01', '10:01') })).toEqual(['TOO_SOON']);
    expect(check({ now: at('2027-03-01', '09:00'), set: { minLeadMinutes: 120 } })).toEqual([
      'TOO_SOON',
    ]);
    expect(check({ now: at('2027-03-01', '08:00'), set: { minLeadMinutes: 120 } })).toEqual([]);
    expect(check({ set: { maxAdvanceDays: 7 } })).toEqual(['TOO_FAR_AHEAD']);
    expect(check({ set: { maxAdvanceDays: 10 } })).toEqual([]);
  });

  it('keeps pick-up and return inside business hours when asked to', () => {
    const set = { withinBusinessHours: true };
    expect(check({ set, start: at('2027-03-01', '08:00') })).toEqual(['OUTSIDE_BUSINESS_HOURS']);
    expect(check({ set, end: at('2027-03-01', '18:30') })).toEqual(['OUTSIDE_BUSINESS_HOURS']);
    expect(
      check({ set, start: at('2027-03-01', '09:00'), end: at('2027-03-01', '18:00') }),
    ).toEqual([]);
    // Overnight is fine as long as both ends are inside hours.
    expect(
      check({ set, start: at('2027-03-01', '17:00'), end: at('2027-03-03', '10:00') }),
    ).toEqual([]);
    // Sunday is closed.
    expect(
      check({ set, start: at('2027-03-06', '10:00'), end: at('2027-03-07', '10:00') }),
    ).toEqual(['OUTSIDE_BUSINESS_HOURS']);
    // Without the rule, any time goes.
    expect(check({ start: at('2027-03-07', '02:00'), end: at('2027-03-07', '04:00') })).toEqual([]);
  });

  it('treats a holiday as closed when business hours apply', () => {
    const holidays = new Set(['2027-03-01']);
    expect(check({ holidays, set: { withinBusinessHours: true } })).toEqual(['ON_HOLIDAY']);
    expect(check({ holidays })).toEqual([]);
  });

  it('rejects a period that touches a blackout range', () => {
    const blackouts = [{ startDate: '2027-03-03', endDate: '2027-03-04', reason: 'Renovation' }];
    expect(check({ blackouts })).toEqual([]);
    expect(check({ blackouts, end: at('2027-03-03', '10:00') })).toEqual(['BLACKED_OUT']);
    expect(
      check({ blackouts, start: at('2027-03-04', '22:00'), end: at('2027-03-05', '02:00') }),
    ).toEqual(['BLACKED_OUT']);
    expect(
      check({ blackouts, start: at('2027-03-05', '00:00'), end: at('2027-03-05', '02:00') }),
    ).toEqual([]);
    // Ending at midnight does not touch the next day.
    expect(
      check({ blackouts, start: at('2027-03-02', '20:00'), end: at('2027-03-03', '00:00') }),
    ).toEqual([]);
  });

  it('reports every broken rule at once', () => {
    expect(
      check({
        set: { minDurationMinutes: 180, maxAdvanceDays: 1 },
        end: at('2027-03-01', '11:10'),
      }),
    ).toEqual(['TOO_SHORT', 'NOT_ON_STEP', 'TOO_FAR_AHEAD']);
  });
});

describe('blockedWindow', () => {
  it('adds preparation before and cleaning and return buffer after', () => {
    const rules = {
      ...DEFAULT_RENTAL_RULES,
      preparationMinutes: 30,
      cleaningMinutes: 60,
      returnBufferMinutes: 15,
    };
    const window = blockedWindow(rules, at('2027-03-01', '10:00'), at('2027-03-01', '12:00'));
    expect(window.from).toEqual(at('2027-03-01', '09:30'));
    expect(window.until).toEqual(at('2027-03-01', '13:15'));
  });
});

describe('lateFee', () => {
  const rules = {
    lateFeeGraceMinutes: 30,
    lateFeeUnit: 'HOUR' as const,
    lateFeeAmount: '100.00',
    lateFeeCap: '450.00',
  };
  const due = at('2027-03-01', '12:00');

  it.each([
    ['11:00', '0.00'],
    ['12:30', '0.00'],
    ['12:31', '100.00'],
    ['13:00', '100.00'],
    ['13:01', '200.00'],
    ['20:00', '450.00'],
  ])('a return at %s costs %s', (time, fee) => {
    expect(lateFee(rules, due, at('2027-03-01', time), 1).toFixed(2)).toBe(fee);
  });

  it('charges per unit rented, and by the day when set so', () => {
    expect(lateFee(rules, due, at('2027-03-01', '13:01'), 3).toFixed(2)).toBe('600.00');
    const daily = {
      lateFeeGraceMinutes: 0,
      lateFeeUnit: 'DAY' as const,
      lateFeeAmount: '500.00',
      lateFeeCap: null,
    };
    expect(lateFee(daily, due, at('2027-03-03', '12:01'), 1).toFixed(2)).toBe('1500.00');
  });
});

describe('cancellationRefundPercent', () => {
  const tiers = [
    { hoursBefore: 72, refundPercent: 100 },
    { hoursBefore: 24, refundPercent: 50 },
  ];
  const start = at('2027-03-10', '10:00');

  it.each([
    ['2027-03-07', '10:00', 100],
    ['2027-03-07', '10:01', 50],
    ['2027-03-09', '10:00', 50],
    ['2027-03-09', '10:01', 0],
    ['2027-03-11', '10:00', 0],
  ])('cancelling on %s at %s refunds %i%%', (date, time, percent) => {
    expect(cancellationRefundPercent(tiers, start, at(date, time))).toBe(percent);
  });

  it('refunds nothing when there are no tiers', () => {
    expect(cancellationRefundPercent([], start, at('2027-01-01'))).toBe(0);
  });
});
