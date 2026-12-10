import {
  RATE_UNIT_LABELS,
  type AddOnInfo,
  type AddOnPricingType,
  type DepositType,
  type PricingRuleInfo,
  type PricingRuleType,
  type RateUnit,
  type RentalRuleValues,
} from '@rentflow/types';
import { formatCalendarDate, formatMoney, formatPercent } from '@/lib/format';

/** 0 = Monday … 6 = Sunday, as the API numbers them. */
export const DAY_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;
const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export const RULE_TYPE_LABELS: Record<PricingRuleType, string> = {
  PEAK: 'Peak hours',
  OFF_PEAK: 'Off-peak hours',
  WEEKEND: 'Weekend',
  HOLIDAY: 'Holiday',
  SEASONAL: 'Season',
  CUSTOMER: 'Customer group',
  LONG_TERM: 'Long rental',
};

export const RULE_TYPE_HINTS: Record<PricingRuleType, string> = {
  PEAK: 'Changes the price of the hours inside a busy time of day.',
  OFF_PEAK: 'Changes the price of the hours inside a quiet time of day.',
  WEEKEND: 'Changes the price of the time that falls on the chosen days.',
  HOLIDAY: 'Changes the price of the time that falls on a business holiday.',
  SEASONAL: 'Changes the price of the time that falls between two dates.',
  CUSTOMER: 'A discount on the whole rental for customers in one group.',
  LONG_TERM: 'A discount on the whole rental once it reaches a certain length.',
};

export const RATE_UNIT_OPTIONS: Record<RateUnit, string> = {
  HALF_HOUR: 'Per half hour',
  HOUR: 'Per hour',
  DAY: 'Per day (24 hours)',
  WEEK: 'Per week (7 days)',
  MONTH: 'Per month (30 days)',
  FIXED: 'Fixed price per booking',
};

export const ADD_ON_PRICING_LABELS: Record<AddOnPricingType, string> = {
  FLAT: 'One-time amount',
  PER_HOUR: 'Amount per hour',
  PER_DAY: 'Amount per day',
  PERCENT: 'Percent of the rental charge',
};

export const DEPOSIT_TYPE_LABELS: Record<DepositType, string> = {
  NONE: 'No deposit',
  FIXED: 'Fixed amount per unit',
  PERCENT: 'Percent of the charges',
};

function count(value: number, unit: string): string {
  return `${value.toLocaleString()} ${unit}${value === 1 ? '' : 's'}`;
}

/** A length of time in words: "30 minutes", "2 hours", "1 day 4 hours". */
export function formatDuration(minutes: number): string {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  const parts = [
    days > 0 && count(days, 'day'),
    hours > 0 && count(hours, 'hour'),
    (rest > 0 || minutes === 0) && count(rest, 'minute'),
  ].filter(Boolean);
  return parts.join(' ');
}

/** "3 days", "1 half hour": so many of a rate's unit. */
export function formatUnits(value: number, unit: RateUnit): string {
  return count(value, RATE_UNIT_LABELS[unit]);
}

/** A signed percentage such as "20.00" or "-10.00" as "+20%" or "−10%". Display only. */
export function formatSignedPercent(percent: string): string {
  const value = Number(percent);
  if (Number.isNaN(value)) return `${percent}%`;
  return `${value < 0 ? '−' : '+'}${Math.abs(value)}%`;
}

interface Scope {
  category: { id: string; name: string } | null;
  product: { id: string; name: string } | null;
}

/** What a rule, add-on, or blackout applies to. */
export function scopeLabel(scope: Scope, everything = 'Everything'): string {
  if (scope.product) return `Product: ${scope.product.name}`;
  if (scope.category) return `Category: ${scope.category.name}`;
  return everything;
}

function dayList(days: readonly number[] | undefined): string {
  if (!days || days.length === 0 || days.length === 7) return 'Every day';
  return [...days]
    .sort((a, b) => a - b)
    .map((day) => DAY_SHORT[day] ?? '?')
    .join(', ');
}

/** When a pricing rule applies, in words. */
export function ruleWhen(rule: PricingRuleInfo): string {
  const c = rule.conditions;
  switch (rule.type) {
    case 'PEAK':
    case 'OFF_PEAK':
      return `${dayList(c.daysOfWeek)}, ${c.startTime ?? '?'} to ${c.endTime ?? '?'}`;
    case 'WEEKEND':
      return dayList(c.daysOfWeek);
    case 'HOLIDAY':
      return 'On business holidays';
    case 'SEASONAL':
      return c.startDate && c.endDate
        ? `${formatCalendarDate(c.startDate)} to ${formatCalendarDate(c.endDate)}`
        : '—';
    case 'CUSTOMER':
      return `Customers in the group “${c.customerTag ?? ''}”`;
    case 'LONG_TERM':
      return c.minDurationMinutes
        ? `Rentals of ${formatDuration(c.minDurationMinutes)} or longer`
        : '—';
  }
}

/** What an add-on or fee costs, in words. */
export function addOnPrice(
  addOn: Pick<AddOnInfo, 'pricingType' | 'amount'>,
  currency: string,
): string {
  switch (addOn.pricingType) {
    case 'PERCENT':
      return `${formatPercent(addOn.amount)} of the rental charge`;
    case 'PER_HOUR':
      return `${formatMoney(addOn.amount, currency)} per hour`;
    case 'PER_DAY':
      return `${formatMoney(addOn.amount, currency)} per day`;
    case 'FLAT':
      return formatMoney(addOn.amount, currency);
  }
}

const yesNo = (value: boolean) => (value ? 'Yes' : 'No');
const orNone = (minutes: number) => (minutes === 0 ? 'None' : formatDuration(minutes));

export interface RuleFact {
  label: string;
  value: string;
}

/**
 * The rules a rule set states, in words. Fields left to inherit are skipped,
 * unless `complete` is set for fully resolved rules, where an empty limit
 * means there is none.
 */
export function describeRules(
  values: RentalRuleValues,
  currency: string,
  { complete = false }: { complete?: boolean } = {},
): RuleFact[] {
  const facts: RuleFact[] = [];
  const add = (label: string, value: string | null) => {
    if (value !== null) facts.push({ label, value });
  };
  const limit = (value: string | null) => value ?? (complete ? 'No limit' : null);
  const duration = (minutes: number | null) => (minutes === null ? null : formatDuration(minutes));
  const buffer = (minutes: number | null) => (minutes === null ? null : orNone(minutes));

  add('Shortest rental', duration(values.minDurationMinutes));
  add('Longest rental', limit(duration(values.maxDurationMinutes)));
  add('Rentals start and end in steps of', duration(values.durationStepMinutes));
  add('Notice needed before a rental starts', buffer(values.minLeadMinutes));
  add(
    'Furthest ahead a rental can start',
    limit(values.maxAdvanceDays === null ? null : count(values.maxAdvanceDays, 'day')),
  );
  add('Preparation time before a rental', buffer(values.preparationMinutes));
  add('Cleaning time after a rental', buffer(values.cleaningMinutes));
  add('Extra time held after the due time', buffer(values.returnBufferMinutes));
  add(
    'Only within business hours',
    values.withinBusinessHours === null ? null : yesNo(values.withinBusinessHours),
  );

  if (values.depositType === 'NONE') add('Deposit', 'None');
  else if (values.depositType !== null && values.depositValue !== null) {
    add(
      'Deposit',
      values.depositType === 'FIXED'
        ? `${formatMoney(values.depositValue, currency)} per unit`
        : `${formatPercent(values.depositValue)} of the charges`,
    );
  }

  if (values.lateFeeAmount !== null && values.lateFeeUnit !== null) {
    add(
      'Late fee',
      Number(values.lateFeeAmount) === 0
        ? 'None'
        : `${formatMoney(values.lateFeeAmount, currency)} per ${values.lateFeeUnit === 'DAY' ? 'day' : 'hour'} late`,
    );
  }
  add('Late fee grace period', buffer(values.lateFeeGraceMinutes));
  add(
    'Most a late fee can reach',
    limit(values.lateFeeCap === null ? null : formatMoney(values.lateFeeCap, currency)),
  );

  if (values.cancellationTiers !== null) {
    add(
      'Refund when cancelling',
      values.cancellationTiers.length === 0
        ? 'No refund once booked'
        : values.cancellationTiers
            .map(
              (tier) =>
                `${tier.refundPercent}% when at least ${count(tier.hoursBefore, 'hour')} before`,
            )
            .join(', '),
    );
  }
  add(
    'Extensions',
    values.extensionAllowed === null ? null : values.extensionAllowed ? 'Allowed' : 'Not allowed',
  );
  return facts;
}
