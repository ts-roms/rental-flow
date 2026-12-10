import { Decimal, ZERO, money, roundMoney } from '@rentflow/database';
import {
  RATE_UNIT_MINUTES,
  TIME_RULE_TYPES,
  type AddOnPricingType,
  type DepositType,
  type DiscountType,
  type PriceBreakdown,
  type PricingRuleConditions,
  type PricingRuleType,
  type QuoteAddOnLine,
  type QuoteAdjustmentLine,
  type QuoteDurationPart,
  type QuoteLine,
  type RateUnit,
} from '@rentflow/types';
import { addLocalDays, clockMinutes, fromLocal, localDatesIn, weekdayOf } from './zoned-time.js';

/**
 * The pricing engine. A pure function of its input: no clock, no database, no
 * randomness, so the same input always produces the same breakdown.
 *
 * Order of calculation:
 *   1. base amount   = duration split into rate units × quantity
 *   2. adjustments   = time rules, each on the share of the rental it covers
 *   3. subtotal      = base + adjustments
 *   4. discounts     = long-term, customer group, discount code (never below zero)
 *   5. add-ons, fees
 *   6. tax           = on everything above (inclusive or exclusive)
 *   7. deposit       = held on top; never taxed
 *
 * Every line is rounded to two places as it is produced and totals are sums
 * of rounded lines, so the breakdown always adds up exactly.
 */

export interface EngineRate {
  unit: RateUnit;
  amount: Decimal;
  /** From `fromUnits` units upward, every unit costs `amount`. */
  tiers: { fromUnits: number; amount: Decimal }[];
}

export interface EngineRule {
  id: string;
  name: string;
  type: PricingRuleType;
  conditions: PricingRuleConditions;
  /** Signed percentage. */
  percent: Decimal;
  priority: number;
}

export interface EngineAddOn {
  id: string;
  name: string;
  pricingType: AddOnPricingType;
  amount: Decimal;
  isMandatory: boolean;
  quantity: number;
}

export interface EngineDiscountCode {
  id: string;
  code: string;
  type: DiscountType;
  value: Decimal;
  minSubtotal: Decimal | null;
}

export interface PricingInput {
  currency: string;
  timezone: string;
  start: Date;
  end: Date;
  quantity: number;
  /** The rates that apply to this product, variant, and branch. */
  rates: EngineRate[];
  /** Active rules already narrowed to this product and branch. */
  rules: EngineRule[];
  /** Local dates that are holidays at this branch. */
  holidays: ReadonlySet<string>;
  customerTag: string | null;
  addOns: EngineAddOn[];
  discountCode: EngineDiscountCode | null;
  tax: { rate: Decimal; inclusive: boolean };
  deposit: { type: DepositType; value: Decimal };
}

export interface PricingResult {
  breakdown: PriceBreakdown;
  /** Set when a discount code was given but the rental charge is below its minimum. */
  discountCodeBelowMinimum: boolean;
}

export class NoRateError extends Error {
  constructor() {
    super('No rate can price this rental.');
  }
}

const HUNDRED = new Decimal(100);
const MINUTE = 60_000;

// --- 1. Duration ------------------------------------------------------------------

function unitAmount(rate: EngineRate, count: number): Decimal {
  let amount = rate.amount;
  let reached = 0;
  for (const tier of rate.tiers) {
    if (tier.fromUnits <= count && tier.fromUnits > reached) {
      reached = tier.fromUnits;
      amount = tier.amount;
    }
  }
  return amount;
}

interface ChargedPart {
  rate: EngineRate;
  count: number;
  unitAmount: Decimal;
  amount: Decimal;
}

const charge = (rate: EngineRate, count: number): ChargedPart => {
  const each = unitAmount(rate, count);
  return { rate, count, unitAmount: each, amount: each.mul(count) };
};

const sum = (parts: ChargedPart[]) => parts.reduce((total, part) => total.add(part.amount), ZERO);

/**
 * Splits a duration into rate units, largest first. A started unit is charged
 * in full. At each unit the remainder either goes to smaller units or is
 * rounded up to one more of this unit, whichever costs less: six days are
 * charged as a week when the week is cheaper than six day rates.
 */
function splitDuration(minutes: number, timed: EngineRate[], index = 0): ChargedPart[] {
  const rate = timed[index];
  if (!rate) throw new NoRateError();
  const length = RATE_UNIT_MINUTES[rate.unit as Exclude<RateUnit, 'FIXED'>];
  const roundedUp = [charge(rate, Math.ceil(minutes / length))];
  const whole = Math.floor(minutes / length);
  const rest = minutes - whole * length;
  if (rest === 0 || index === timed.length - 1) return roundedUp;
  const split = [
    ...(whole > 0 ? [charge(rate, whole)] : []),
    ...splitDuration(rest, timed, index + 1),
  ];
  return sum(roundedUp).lt(sum(split)) ? roundedUp : split;
}

function priceDuration(minutes: number, rates: EngineRate[]): ChargedPart[] {
  const fixed = rates.find((rate) => rate.unit === 'FIXED');
  if (fixed) return [charge(fixed, 1)];
  const timed = rates
    .filter((rate) => rate.unit !== 'FIXED')
    .sort(
      (a, b) =>
        RATE_UNIT_MINUTES[b.unit as Exclude<RateUnit, 'FIXED'>] -
        RATE_UNIT_MINUTES[a.unit as Exclude<RateUnit, 'FIXED'>],
    );
  return splitDuration(minutes, timed);
}

// --- 2. Time rules ------------------------------------------------------------------

const typeRank = (type: PricingRuleType) => {
  const rank = TIME_RULE_TYPES.indexOf(type);
  return rank === -1 ? TIME_RULE_TYPES.length : rank;
};

/** Higher priority first; then holiday, seasonal, weekend, peak, off-peak; then id. */
const byPrecedence = (a: EngineRule, b: EngineRule) =>
  b.priority - a.priority || typeRank(a.type) - typeRank(b.type) || (a.id < b.id ? -1 : 1);

/** The part of one local day a rule covers, as minutes after midnight, or null. */
function windowOn(
  rule: EngineRule,
  date: string,
  holidays: ReadonlySet<string>,
): [number, number] | null {
  const { conditions } = rule;
  const weekday = weekdayOf(date);
  switch (rule.type) {
    case 'HOLIDAY':
      return holidays.has(date) ? [0, 1440] : null;
    case 'SEASONAL':
      return conditions.startDate !== undefined &&
        conditions.endDate !== undefined &&
        conditions.startDate <= date &&
        date <= conditions.endDate
        ? [0, 1440]
        : null;
    case 'WEEKEND':
      return (conditions.daysOfWeek?.length ? conditions.daysOfWeek : [5, 6]).includes(weekday)
        ? [0, 1440]
        : null;
    case 'PEAK':
    case 'OFF_PEAK': {
      if (conditions.daysOfWeek?.length && !conditions.daysOfWeek.includes(weekday)) return null;
      const from = clockMinutes(conditions.startTime ?? '00:00');
      const to = clockMinutes(conditions.endTime ?? '24:00');
      return to > from ? [from, to] : null;
    }
    default:
      return null;
  }
}

/**
 * Milliseconds of the rental each time rule governs. Where rules overlap, one
 * wins by precedence, so no moment is adjusted twice.
 */
function timeRuleCoverage(input: PricingInput): Map<EngineRule, number> {
  const rules = input.rules
    .filter((rule) => TIME_RULE_TYPES.includes(rule.type))
    .sort(byPrecedence);
  const covered = new Map<EngineRule, number>();
  if (rules.length === 0) return covered;
  const rentalStart = input.start.getTime();
  const rentalEnd = input.end.getTime();

  for (const date of localDatesIn(input.start, input.end, input.timezone)) {
    const spans: { rule: EngineRule; from: number; to: number }[] = [];
    for (const rule of rules) {
      const window = windowOn(rule, date, input.holidays);
      if (!window) continue;
      const at = (minutes: number) =>
        minutes >= 1440
          ? fromLocal(addLocalDays(date, 1), minutes - 1440, input.timezone)
          : fromLocal(date, minutes, input.timezone);
      const from = Math.max(at(window[0]), rentalStart);
      const to = Math.min(at(window[1]), rentalEnd);
      if (to > from) spans.push({ rule, from, to });
    }
    if (spans.length === 0) continue;
    const points = [...new Set(spans.flatMap((span) => [span.from, span.to]))].sort(
      (a, b) => a - b,
    );
    for (let i = 0; i + 1 < points.length; i += 1) {
      const from = points[i] as number;
      const to = points[i + 1] as number;
      // `spans` keeps the precedence order of `rules`, so the first match wins.
      const winner = spans.find((span) => span.from <= from && span.to >= to);
      if (winner) covered.set(winner.rule, (covered.get(winner.rule) ?? 0) + (to - from));
    }
  }
  return covered;
}

// --- 4. Discounts ---------------------------------------------------------------------

function pickLongTerm(rules: EngineRule[], minutes: number): EngineRule | undefined {
  return rules
    .filter(
      (rule) => rule.type === 'LONG_TERM' && minutes >= (rule.conditions.minDurationMinutes ?? 0),
    )
    .sort(
      (a, b) =>
        b.priority - a.priority ||
        (b.conditions.minDurationMinutes ?? 0) - (a.conditions.minDurationMinutes ?? 0) ||
        (a.id < b.id ? -1 : 1),
    )[0];
}

function pickCustomer(rules: EngineRule[], tag: string | null): EngineRule | undefined {
  if (!tag) return undefined;
  const wanted = tag.trim().toLowerCase();
  return rules
    .filter(
      (rule) =>
        rule.type === 'CUSTOMER' && rule.conditions.customerTag?.trim().toLowerCase() === wanted,
    )
    .sort(byPrecedence)[0];
}

// --- The engine -----------------------------------------------------------------------

export function priceRental(input: PricingInput): PricingResult {
  const totalMs = input.end.getTime() - input.start.getTime();
  if (!(totalMs > 0)) throw new RangeError('A rental must end after it starts.');
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    throw new RangeError('Quantity must be a whole number of at least 1.');
  }
  const minutes = Math.ceil(totalMs / MINUTE);

  // 1. Base amount.
  const charged = priceDuration(minutes, input.rates);
  const parts: QuoteDurationPart[] = charged.map((part) => ({
    unit: part.rate.unit,
    count: part.count,
    unitAmount: money(part.unitAmount),
    amount: money(part.amount),
  }));
  const smallest = charged[charged.length - 1] as ChargedPart;
  const baseAmount = roundMoney(sum(charged).mul(input.quantity));

  // 2. Time rules.
  const adjustments: QuoteAdjustmentLine[] = [];
  let subtotal = baseAmount;
  for (const [rule, ms] of timeRuleCoverage(input)) {
    const amount = roundMoney(baseAmount.mul(ms).div(totalMs).mul(rule.percent).div(HUNDRED));
    if (amount.isZero()) continue;
    adjustments.push({
      sourceId: rule.id,
      label: rule.name,
      type: rule.type,
      percent: money(rule.percent),
      minutes: Math.round(ms / MINUTE),
      amount: money(amount),
    });
    subtotal = subtotal.add(amount);
  }
  // 3. A set of large off-peak discounts can never push the charge below zero.
  if (subtotal.lt(0)) subtotal = ZERO;

  // 4. Discounts, each on the subtotal, together never more than the subtotal.
  const discounts: QuoteLine[] = [];
  let discountTotal = ZERO;
  const takeOff = (sourceId: string, label: string, wanted: Decimal) => {
    const amount = Decimal.min(roundMoney(wanted), subtotal.sub(discountTotal));
    if (amount.lte(0)) return;
    discounts.push({ sourceId, label, amount: money(amount.neg()) });
    discountTotal = discountTotal.add(amount);
  };
  for (const rule of [
    pickLongTerm(input.rules, minutes),
    pickCustomer(input.rules, input.customerTag),
  ]) {
    if (rule) takeOff(rule.id, rule.name, subtotal.mul(rule.percent.abs()).div(HUNDRED));
  }
  let discountCodeBelowMinimum = false;
  if (input.discountCode) {
    const code = input.discountCode;
    if (code.minSubtotal && subtotal.lt(code.minSubtotal)) {
      discountCodeBelowMinimum = true;
    } else {
      takeOff(
        code.id,
        `Code ${code.code}`,
        code.type === 'PERCENT' ? subtotal.mul(code.value).div(HUNDRED) : code.value,
      );
    }
  }
  const rentalCharge = subtotal.sub(discountTotal);

  // 5. Add-ons and mandatory fees.
  const addOns: QuoteAddOnLine[] = [];
  const serviceFees: QuoteAddOnLine[] = [];
  let addOnTotal = ZERO;
  let serviceFeeTotal = ZERO;
  for (const addOn of input.addOns) {
    const quantity = addOn.pricingType === 'PERCENT' ? 1 : Math.max(1, addOn.quantity);
    const each =
      addOn.pricingType === 'PERCENT'
        ? rentalCharge.mul(addOn.amount).div(HUNDRED)
        : addOn.pricingType === 'PER_HOUR'
          ? addOn.amount.mul(Math.ceil(minutes / 60))
          : addOn.pricingType === 'PER_DAY'
            ? addOn.amount.mul(Math.ceil(minutes / 1440))
            : addOn.amount;
    const amount = roundMoney(each.mul(quantity));
    const line: QuoteAddOnLine = {
      sourceId: addOn.id,
      label: addOn.name,
      pricingType: addOn.pricingType,
      quantity,
      amount: money(amount),
    };
    if (addOn.isMandatory) {
      serviceFees.push(line);
      serviceFeeTotal = serviceFeeTotal.add(amount);
    } else {
      addOns.push(line);
      addOnTotal = addOnTotal.add(amount);
    }
  }

  // 6. Tax.
  const taxable = rentalCharge.add(addOnTotal).add(serviceFeeTotal);
  const taxAmount = input.tax.inclusive
    ? roundMoney(taxable.sub(taxable.div(input.tax.rate.div(HUNDRED).add(1))))
    : roundMoney(taxable.mul(input.tax.rate).div(HUNDRED));
  const chargesTotal = input.tax.inclusive ? taxable : taxable.add(taxAmount);

  // 7. Deposit.
  const deposit =
    input.deposit.type === 'FIXED'
      ? roundMoney(input.deposit.value.mul(input.quantity))
      : input.deposit.type === 'PERCENT'
        ? roundMoney(chargesTotal.mul(input.deposit.value).div(HUNDRED))
        : ZERO;

  return {
    discountCodeBelowMinimum,
    breakdown: {
      currency: input.currency,
      baseRate: { unit: smallest.rate.unit, amount: money(smallest.unitAmount) },
      duration: { minutes, parts },
      quantity: input.quantity,
      baseAmount: money(baseAmount),
      adjustments,
      subtotal: money(subtotal),
      discounts,
      discountTotal: money(discountTotal.neg()),
      addOns,
      addOnTotal: money(addOnTotal),
      serviceFees,
      serviceFeeTotal: money(serviceFeeTotal),
      tax: {
        rate: money(input.tax.rate),
        inclusive: input.tax.inclusive,
        taxableAmount: money(taxable),
        amount: money(taxAmount),
      },
      chargesTotal: money(chargesTotal),
      deposit: money(deposit),
      totalPayable: money(chargesTotal.add(deposit)),
    },
  };
}
