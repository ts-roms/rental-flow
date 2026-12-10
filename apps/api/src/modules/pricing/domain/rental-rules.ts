import { Decimal, ZERO, roundMoney } from '@rentflow/database';
import {
  DEFAULT_RENTAL_RULES,
  WEEKDAYS,
  type BusinessHours,
  type CancellationTier,
  type EffectiveRentalRules,
  type PeriodIssue,
  type RentalRuleValues,
} from '@rentflow/types';
import { addLocalDays, clockMinutes, toLocal, weekdayOf } from './zoned-time.js';

const MINUTE = 60_000;

/**
 * Merges rule sets, most specific first (product, category, parent category,
 * business). Each field takes the first value that is set; what nobody sets
 * falls back to the platform default.
 */
export function resolveRentalRules(
  sets: readonly (Partial<RentalRuleValues> | null | undefined)[],
): EffectiveRentalRules {
  const resolved: Record<string, unknown> = { ...DEFAULT_RENTAL_RULES };
  for (const field of Object.keys(DEFAULT_RENTAL_RULES) as (keyof EffectiveRentalRules)[]) {
    for (const set of sets) {
      const value = set?.[field];
      if (value !== null && value !== undefined) {
        resolved[field] = value;
        break;
      }
    }
  }
  const rules = resolved as unknown as EffectiveRentalRules;
  return {
    ...rules,
    cancellationTiers: [...rules.cancellationTiers].sort((a, b) => b.hoursBefore - a.hoursBefore),
  };
}

export interface PeriodCheckInput {
  rules: EffectiveRentalRules;
  start: Date;
  end: Date;
  now: Date;
  timezone: string;
  businessHours: BusinessHours;
  /** Local dates that are holidays at the branch. */
  holidays: ReadonlySet<string>;
  /** Local date ranges, inclusive, during which this product cannot be rented. */
  blackouts: readonly { startDate: string; endDate: string; reason: string }[];
}

const describeMinutes = (minutes: number): string => {
  if (minutes % 1440 === 0) return `${minutes / 1440} day${minutes === 1440 ? '' : 's'}`;
  if (minutes % 60 === 0) return `${minutes / 60} hour${minutes === 60 ? '' : 's'}`;
  return `${minutes} minutes`;
};

/** Everything about a requested period that breaks the rental rules. Empty means it is allowed. */
export function checkPeriod(input: PeriodCheckInput): PeriodIssue[] {
  const { rules, start, end, now, timezone } = input;
  const length = end.getTime() - start.getTime();
  if (!(length > 0)) {
    return [{ code: 'END_BEFORE_START', message: 'The rental must end after it starts.' }];
  }
  const issues: PeriodIssue[] = [];
  const minutes = length / MINUTE;

  if (minutes < rules.minDurationMinutes) {
    issues.push({
      code: 'TOO_SHORT',
      message: `The shortest rental is ${describeMinutes(rules.minDurationMinutes)}.`,
    });
  }
  if (rules.maxDurationMinutes !== null && minutes > rules.maxDurationMinutes) {
    issues.push({
      code: 'TOO_LONG',
      message: `The longest rental is ${describeMinutes(rules.maxDurationMinutes)}.`,
    });
  }
  if (minutes % rules.durationStepMinutes !== 0) {
    issues.push({
      code: 'NOT_ON_STEP',
      message: `Rentals are booked in steps of ${describeMinutes(rules.durationStepMinutes)}.`,
    });
  }
  if (start.getTime() < now.getTime() + rules.minLeadMinutes * MINUTE) {
    issues.push({
      code: 'TOO_SOON',
      message:
        rules.minLeadMinutes > 0
          ? `Rentals must be booked at least ${describeMinutes(rules.minLeadMinutes)} ahead.`
          : 'The rental cannot start in the past.',
    });
  }
  if (
    rules.maxAdvanceDays !== null &&
    start.getTime() > now.getTime() + rules.maxAdvanceDays * 1440 * MINUTE
  ) {
    issues.push({
      code: 'TOO_FAR_AHEAD',
      message: `Rentals can be booked at most ${rules.maxAdvanceDays} days ahead.`,
    });
  }

  const from = toLocal(start, timezone);
  let until = toLocal(end, timezone);
  // A rental ending at midnight ends on the day before, at 24:00.
  if (until.minutes === 0 && end.getTime() % MINUTE === 0) {
    until = { date: addLocalDays(until.date, -1), minutes: 1440 };
  }

  if (rules.withinBusinessHours) {
    const holiday = [from.date, until.date].find((date) => input.holidays.has(date));
    if (holiday) {
      issues.push({ code: 'ON_HOLIDAY', message: `The business is closed on ${holiday}.` });
    } else {
      const open = (date: string) => {
        const weekday = WEEKDAYS[weekdayOf(date)];
        return weekday ? (input.businessHours[weekday] ?? null) : null;
      };
      const first = open(from.date);
      const last = open(until.date);
      const inside =
        first !== null &&
        last !== null &&
        from.minutes >= clockMinutes(first.open) &&
        from.minutes <= clockMinutes(first.close) &&
        until.minutes >= clockMinutes(last.open) &&
        until.minutes <= clockMinutes(last.close);
      if (!inside) {
        issues.push({
          code: 'OUTSIDE_BUSINESS_HOURS',
          message: 'The rental must start and end during business hours.',
        });
      }
    }
  }

  const blackout = input.blackouts.find(
    (range) => range.startDate <= until.date && range.endDate >= from.date,
  );
  if (blackout) {
    issues.push({
      code: 'BLACKED_OUT',
      message: blackout.reason
        ? `Not available from ${blackout.startDate} to ${blackout.endDate}: ${blackout.reason}.`
        : `Not available from ${blackout.startDate} to ${blackout.endDate}.`,
    });
  }
  return issues;
}

/** The time a rental takes out of the calendar: the rental plus its buffers. */
export function blockedWindow(
  rules: EffectiveRentalRules,
  start: Date,
  end: Date,
): { from: Date; until: Date } {
  return {
    from: new Date(start.getTime() - rules.preparationMinutes * MINUTE),
    until: new Date(end.getTime() + (rules.cleaningMinutes + rules.returnBufferMinutes) * MINUTE),
  };
}

/**
 * The late fee for a return. Nothing is owed inside the grace period; past
 * it, every started hour or day since the due time is charged, per unit
 * rented, up to the cap.
 */
export function lateFee(
  rules: Pick<
    EffectiveRentalRules,
    'lateFeeGraceMinutes' | 'lateFeeUnit' | 'lateFeeAmount' | 'lateFeeCap'
  >,
  dueAt: Date,
  returnedAt: Date,
  quantity: number,
): Decimal {
  const lateMs = returnedAt.getTime() - dueAt.getTime();
  if (lateMs <= rules.lateFeeGraceMinutes * MINUTE) return ZERO;
  const unitMs = (rules.lateFeeUnit === 'DAY' ? 1440 : 60) * MINUTE;
  let perUnit = new Decimal(rules.lateFeeAmount).mul(Math.ceil(lateMs / unitMs));
  if (rules.lateFeeCap !== null) perUnit = Decimal.min(perUnit, new Decimal(rules.lateFeeCap));
  return roundMoney(perUnit.mul(quantity));
}

/** The share of the charges refunded when cancelling at `cancelledAt`. */
export function cancellationRefundPercent(
  tiers: readonly CancellationTier[],
  start: Date,
  cancelledAt: Date,
): number {
  const hoursAhead = (start.getTime() - cancelledAt.getTime()) / (60 * MINUTE);
  let best = 0;
  let reached = -1;
  for (const tier of tiers) {
    if (hoursAhead >= tier.hoursBefore && tier.hoursBefore > reached) {
      reached = tier.hoursBefore;
      best = tier.refundPercent;
    }
  }
  return best;
}
