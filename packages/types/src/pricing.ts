// --- Rates ---------------------------------------------------------------------

/**
 * What a rate is charged per. Time units are exact lengths, not calendar
 * periods: a DAY is 24 hours from the start, a WEEK 7 days, a MONTH 30 days.
 * FIXED is one price for the booking whatever its length.
 */
export type RateUnit = 'HALF_HOUR' | 'HOUR' | 'DAY' | 'WEEK' | 'MONTH' | 'FIXED';
export const RATE_UNITS: readonly RateUnit[] = [
  'HALF_HOUR',
  'HOUR',
  'DAY',
  'WEEK',
  'MONTH',
  'FIXED',
];

export const RATE_UNIT_MINUTES: Record<Exclude<RateUnit, 'FIXED'>, number> = {
  HALF_HOUR: 30,
  HOUR: 60,
  DAY: 1440,
  WEEK: 10_080,
  MONTH: 43_200,
};

export const RATE_UNIT_LABELS: Record<RateUnit, string> = {
  HALF_HOUR: 'half hour',
  HOUR: 'hour',
  DAY: 'day',
  WEEK: 'week',
  MONTH: 'month',
  FIXED: 'booking',
};

/** From `fromUnits` units upward, every unit costs `amount` instead of the rate's amount. */
export interface RateTier {
  fromUnits: number;
  /** Decimal string. */
  amount: string;
}

export interface RateInfo {
  id: string;
  /** Null: applies to every variant. */
  variant: { id: string; name: string } | null;
  /** Null: applies at every branch. */
  branch: { id: string; name: string } | null;
  unit: RateUnit;
  amount: string;
  tiers: RateTier[];
}

// --- Pricing rules ---------------------------------------------------------------

/**
 * Time rules (PEAK, OFF_PEAK, WEEKEND, HOLIDAY, SEASONAL) change the price of
 * the part of a rental that falls inside them. CUSTOMER and LONG_TERM are
 * discounts on the whole rental.
 */
export type PricingRuleType =
  'PEAK' | 'OFF_PEAK' | 'WEEKEND' | 'HOLIDAY' | 'SEASONAL' | 'CUSTOMER' | 'LONG_TERM';

export const PRICING_RULE_TYPES: readonly PricingRuleType[] = [
  'PEAK',
  'OFF_PEAK',
  'WEEKEND',
  'HOLIDAY',
  'SEASONAL',
  'CUSTOMER',
  'LONG_TERM',
];

export const TIME_RULE_TYPES: readonly PricingRuleType[] = [
  'HOLIDAY',
  'SEASONAL',
  'WEEKEND',
  'PEAK',
  'OFF_PEAK',
];

export interface PricingRuleConditions {
  /** PEAK, OFF_PEAK, WEEKEND: 0 = Monday … 6 = Sunday. Empty means every day. */
  daysOfWeek?: number[];
  /** PEAK, OFF_PEAK: local "HH:MM" window. `endTime` "24:00" is the end of the day. */
  startTime?: string;
  endTime?: string;
  /** SEASONAL: local dates, both inclusive, "YYYY-MM-DD". */
  startDate?: string;
  endDate?: string;
  /** CUSTOMER: the customer group this applies to. */
  customerTag?: string;
  /** LONG_TERM: applies from this rental length upward. */
  minDurationMinutes?: number;
}

export interface PricingRuleInfo {
  id: string;
  name: string;
  type: PricingRuleType;
  /** All null: applies to every product. */
  category: { id: string; name: string } | null;
  product: { id: string; name: string } | null;
  branch: { id: string; name: string } | null;
  conditions: PricingRuleConditions;
  /** Signed percentage as a decimal string: "20.00" adds 20%, "-10.00" takes 10% off. */
  adjustmentPercent: string;
  /** Higher wins when two time rules cover the same moment. */
  priority: number;
  isActive: boolean;
}

// --- Add-ons and fees ---------------------------------------------------------------

/** FLAT: once. PER_HOUR / PER_DAY: per started hour or day. PERCENT: of the rental charge. */
export type AddOnPricingType = 'FLAT' | 'PER_HOUR' | 'PER_DAY' | 'PERCENT';
export const ADD_ON_PRICING_TYPES: readonly AddOnPricingType[] = [
  'FLAT',
  'PER_HOUR',
  'PER_DAY',
  'PERCENT',
];

export interface AddOnInfo {
  id: string;
  name: string;
  description: string;
  pricingType: AddOnPricingType;
  /** An amount, or a percentage when `pricingType` is PERCENT. Decimal string. */
  amount: string;
  /** A mandatory add-on is a service fee: it is always charged. */
  isMandatory: boolean;
  category: { id: string; name: string } | null;
  product: { id: string; name: string } | null;
  isActive: boolean;
}

// --- Discount codes -------------------------------------------------------------------

export type DiscountType = 'PERCENT' | 'FIXED';

export interface DiscountCodeInfo {
  id: string;
  code: string;
  description: string;
  type: DiscountType;
  /** A percentage or an amount. Decimal string. */
  value: string;
  /** The rental charge must reach this for the code to apply. */
  minSubtotal: string | null;
  maxUses: number | null;
  usedCount: number;
  /** ISO timestamps; null means open-ended. */
  validFrom: string | null;
  validTo: string | null;
  isActive: boolean;
}

// --- Rental rules ----------------------------------------------------------------------

export type DepositType = 'NONE' | 'FIXED' | 'PERCENT';
export type LateFeeUnit = 'HOUR' | 'DAY';

/** Refund when cancelling at least `hoursBefore` hours ahead of the start. */
export interface CancellationTier {
  hoursBefore: number;
  refundPercent: number;
}

/**
 * Rules for when and how something can be rented. Every field may be null in
 * a stored rule set, meaning "use the next more general rule set".
 */
export interface RentalRuleValues {
  minDurationMinutes: number | null;
  maxDurationMinutes: number | null;
  /** Rentals start, end, and extend in multiples of this. */
  durationStepMinutes: number | null;
  /** Shortest notice before the start. */
  minLeadMinutes: number | null;
  /** Furthest ahead a rental may start. */
  maxAdvanceDays: number | null;
  /** Time blocked before the rental for preparation. */
  preparationMinutes: number | null;
  /** Time blocked after the rental for cleaning. */
  cleaningMinutes: number | null;
  /** Extra time blocked after the due time in case of a late return. */
  returnBufferMinutes: number | null;
  /** The rental must start and end inside business hours, on days that are open. */
  withinBusinessHours: boolean | null;
  depositType: DepositType | null;
  /** An amount per unit (FIXED) or a percentage of the charges (PERCENT). */
  depositValue: string | null;
  lateFeeGraceMinutes: number | null;
  lateFeeUnit: LateFeeUnit | null;
  /** Charged per started hour or day after the grace period, per unit rented. */
  lateFeeAmount: string | null;
  /** The most a late fee can reach, per unit rented. Null: no cap. */
  lateFeeCap: string | null;
  /** Sorted by `hoursBefore` descending. Empty: no refund once booked. */
  cancellationTiers: CancellationTier[] | null;
  extensionAllowed: boolean | null;
}

export type RentalRuleField = keyof RentalRuleValues;

/** Where a rule set applies. Both null: the business default. */
export interface RentalRuleSetInfo {
  id: string;
  category: { id: string; name: string } | null;
  product: { id: string; name: string } | null;
  values: RentalRuleValues;
}

/** Fully resolved rules: nothing left to inherit. */
export interface EffectiveRentalRules {
  minDurationMinutes: number;
  maxDurationMinutes: number | null;
  durationStepMinutes: number;
  minLeadMinutes: number;
  maxAdvanceDays: number | null;
  preparationMinutes: number;
  cleaningMinutes: number;
  returnBufferMinutes: number;
  withinBusinessHours: boolean;
  depositType: DepositType;
  depositValue: string;
  lateFeeGraceMinutes: number;
  lateFeeUnit: LateFeeUnit;
  lateFeeAmount: string;
  lateFeeCap: string | null;
  cancellationTiers: CancellationTier[];
  extensionAllowed: boolean;
}

export const DEFAULT_RENTAL_RULES: EffectiveRentalRules = {
  minDurationMinutes: 30,
  maxDurationMinutes: null,
  durationStepMinutes: 30,
  minLeadMinutes: 0,
  maxAdvanceDays: null,
  preparationMinutes: 0,
  cleaningMinutes: 0,
  returnBufferMinutes: 0,
  withinBusinessHours: false,
  depositType: 'NONE',
  depositValue: '0.00',
  lateFeeGraceMinutes: 0,
  lateFeeUnit: 'HOUR',
  lateFeeAmount: '0.00',
  lateFeeCap: null,
  cancellationTiers: [],
  extensionAllowed: true,
};

export interface BlackoutInfo {
  id: string;
  /** Local dates, both inclusive, "YYYY-MM-DD". */
  startDate: string;
  endDate: string;
  reason: string;
  category: { id: string; name: string } | null;
  product: { id: string; name: string } | null;
  branch: { id: string; name: string } | null;
}

// --- Quotes ------------------------------------------------------------------------------

export interface QuoteDurationPart {
  unit: RateUnit;
  count: number;
  /** Price of one unit, after any tier. */
  unitAmount: string;
  amount: string;
}

export interface QuoteLine {
  /** The rule, add-on, or discount code this line comes from. */
  sourceId: string | null;
  label: string;
  /** Signed: surcharges and charges are positive, discounts negative. */
  amount: string;
}

export interface QuoteAdjustmentLine extends QuoteLine {
  type: PricingRuleType;
  /** Signed percentage, for example "20.00". */
  percent: string;
  /** Minutes of the rental the rule covers. */
  minutes: number;
}

export interface QuoteAddOnLine extends QuoteLine {
  pricingType: AddOnPricingType;
  quantity: number;
}

/**
 * The full price of one rental line. All amounts are decimal strings in the
 * tenant currency, rounded to two places; every total is the sum of the
 * rounded lines above it, so the figures always reconcile.
 */
export interface PriceBreakdown {
  currency: string;
  /** The rate the price is built on: the smallest unit used. */
  baseRate: { unit: RateUnit; amount: string };
  duration: {
    minutes: number;
    /** What is charged: for example 1 week + 3 days for a 10-day rental. */
    parts: QuoteDurationPart[];
  };
  quantity: number;
  /** Duration parts × quantity, before anything else. */
  baseAmount: string;
  /** Peak, weekend, holiday, seasonal, and off-peak adjustments. */
  adjustments: QuoteAdjustmentLine[];
  /** baseAmount + adjustments. */
  subtotal: string;
  /** Automatic discounts and the discount code. Amounts are negative. */
  discounts: QuoteLine[];
  discountTotal: string;
  /** Extras the customer chose. */
  addOns: QuoteAddOnLine[];
  addOnTotal: string;
  /** Mandatory fees. */
  serviceFees: QuoteAddOnLine[];
  serviceFeeTotal: string;
  tax: {
    /** Percentage, for example "12.00". */
    rate: string;
    /** When true the prices above already include tax and `amount` is the tax inside them. */
    inclusive: boolean;
    /** What the tax is computed on. */
    taxableAmount: string;
    amount: string;
  };
  /** Everything owed for the rental itself, tax included. */
  chargesTotal: string;
  /** Refundable security deposit. Held, not earned: never part of revenue or tax. */
  deposit: string;
  /** chargesTotal + deposit. */
  totalPayable: string;
}

export type PeriodIssueCode =
  | 'END_BEFORE_START'
  | 'TOO_SHORT'
  | 'TOO_LONG'
  | 'NOT_ON_STEP'
  | 'TOO_SOON'
  | 'TOO_FAR_AHEAD'
  | 'OUTSIDE_BUSINESS_HOURS'
  | 'ON_HOLIDAY'
  | 'BLACKED_OUT';

export interface PeriodIssue {
  code: PeriodIssueCode;
  message: string;
}

export interface QuoteInfo {
  product: { id: string; name: string };
  variant: { id: string; name: string } | null;
  branch: { id: string; name: string };
  /** ISO timestamps (UTC). */
  start: string;
  end: string;
  timezone: string;
  breakdown: PriceBreakdown;
  /** Rental rules the requested period breaks. A booking would be refused for these. */
  issues: PeriodIssue[];
  /** The time that would be blocked around the rental, with buffers. */
  blockedFrom: string;
  blockedUntil: string;
  /** Why the discount code was not applied, when one was given and refused. */
  discountCodeMessage: string | null;
}

/** What is stored with a confirmed booking so its price can never drift. */
export interface PricingSnapshot {
  version: 1;
  quotedAt: string;
  quote: QuoteInfo;
}

export const PricingErrorCodes = {
  /** The product has no rate that can price this rental. */
  NO_RATE: 'NO_RATE',
} as const;
