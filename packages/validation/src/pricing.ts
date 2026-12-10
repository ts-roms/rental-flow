import { z } from 'zod';
import { moneySchema } from './saas.js';

const uuid = z.uuid();
const optionalId = uuid.nullable().default(null);
const text = (max: number) => z.string().trim().max(max).default('');
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, 'Use 24-hour HH:MM');
/** A calendar date that exists: "2027-02-31" is refused, which Date.parse alone would accept. */
const isRealDate = (value: string) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine(isRealDate, 'Enter a real date');
const toMinutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));

const oneScope = (value: { categoryId: string | null; productId: string | null }) =>
  value.categoryId === null || value.productId === null;
const oneScopeIssue = {
  path: ['productId'],
  message: 'Choose a category or a product, not both',
};

// ---------------------------------------------------------------------------
// Rates
// ---------------------------------------------------------------------------

const rateUnit = z.enum(['HALF_HOUR', 'HOUR', 'DAY', 'WEEK', 'MONTH', 'FIXED']);

const rateSchema = z
  .object({
    variantId: optionalId,
    branchId: optionalId,
    unit: rateUnit,
    amount: moneySchema,
    tiers: z
      .array(
        z.object({
          fromUnits: z.number().int().min(2, 'A tier starts at 2 units or more').max(10_000),
          amount: moneySchema,
        }),
      )
      .max(10)
      .default([])
      .refine((tiers) => new Set(tiers.map((tier) => tier.fromUnits)).size === tiers.length, {
        message: 'Each tier needs its own starting point',
      })
      .transform((tiers) => [...tiers].sort((a, b) => a.fromUnits - b.fromUnits)),
  })
  .refine((rate) => rate.unit !== 'FIXED' || rate.tiers.length === 0, {
    path: ['tiers'],
    message: 'A fixed price has no tiers',
  });

const scopeKey = (rate: { variantId: string | null; branchId: string | null }) =>
  `${rate.variantId ?? ''}|${rate.branchId ?? ''}`;

/** The complete set of rates of one product. Saving replaces what was there. */
export const productRatesSchema = z.object({
  rates: z
    .array(rateSchema)
    .max(120)
    .superRefine((rates, ctx) => {
      const seen = new Set<string>();
      const units = new Map<string, Set<string>>();
      rates.forEach((rate, index) => {
        const scope = scopeKey(rate);
        const key = `${scope}|${rate.unit}`;
        if (seen.has(key)) {
          ctx.addIssue({
            code: 'custom',
            path: [index, 'unit'],
            message: 'This rate is listed twice',
          });
        }
        seen.add(key);
        units.set(scope, (units.get(scope) ?? new Set()).add(rate.unit));
      });
      rates.forEach((rate, index) => {
        const inScope = units.get(scopeKey(rate));
        if (rate.unit === 'FIXED' && inScope && inScope.size > 1) {
          ctx.addIssue({
            code: 'custom',
            path: [index, 'unit'],
            message: 'A fixed price cannot be combined with time-based rates',
          });
        }
      });
    }),
});
export type ProductRatesInput = z.infer<typeof productRatesSchema>;

// ---------------------------------------------------------------------------
// Pricing rules
// ---------------------------------------------------------------------------

const pricingRuleType = z.enum([
  'PEAK',
  'OFF_PEAK',
  'WEEKEND',
  'HOLIDAY',
  'SEASONAL',
  'CUSTOMER',
  'LONG_TERM',
]);

/** A signed percentage with at most two decimals: "20", "-12.5". */
const signedPercent = z
  .string()
  .trim()
  .regex(/^-?\d{1,4}(\.\d{1,2})?$/, 'Enter a percentage such as 20 or -12.5')
  .refine((value) => Number(value) !== 0, 'Enter a percentage other than 0')
  .refine((value) => Number(value) >= -100, 'A discount cannot exceed 100%')
  .refine((value) => Number(value) <= 1000, 'Must be 1000 or less');

const conditionsSchema = z
  .object({
    daysOfWeek: z
      .array(z.number().int().min(0).max(6))
      .max(7)
      .refine((days) => new Set(days).size === days.length, 'Each day can be listed once'),
    startTime: clock,
    endTime: clock,
    startDate: localDate,
    endDate: localDate,
    customerTag: z.string().trim().min(1).max(40),
    minDurationMinutes: z.number().int().min(1).max(5_256_000),
  })
  .partial();

export const pricingRuleSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter a name').max(80),
    type: pricingRuleType,
    categoryId: optionalId,
    productId: optionalId,
    branchId: optionalId,
    conditions: conditionsSchema.default({}),
    adjustmentPercent: signedPercent,
    priority: z.number().int().min(0).max(1000).default(0),
    isActive: z.boolean().default(true),
  })
  .refine(oneScope, oneScopeIssue)
  .superRefine((rule, ctx) => {
    const { conditions: c } = rule;
    const need = (field: keyof typeof c, message: string) => {
      if (c[field] === undefined) {
        ctx.addIssue({ code: 'custom', path: ['conditions', field], message });
      }
    };
    if (rule.type === 'PEAK' || rule.type === 'OFF_PEAK') {
      need('startTime', 'Enter when the window starts');
      need('endTime', 'Enter when the window ends');
      if (c.startTime && c.endTime && toMinutes(c.endTime) <= toMinutes(c.startTime)) {
        ctx.addIssue({
          code: 'custom',
          path: ['conditions', 'endTime'],
          message: 'Must be later than the start. For a window past midnight, add two rules.',
        });
      }
    }
    if (rule.type === 'SEASONAL') {
      need('startDate', 'Enter the first day');
      need('endDate', 'Enter the last day');
      if (c.startDate && c.endDate && c.endDate < c.startDate) {
        ctx.addIssue({
          code: 'custom',
          path: ['conditions', 'endDate'],
          message: 'Must be on or after the first day',
        });
      }
    }
    if (rule.type === 'CUSTOMER') need('customerTag', 'Enter the customer group');
    if (rule.type === 'LONG_TERM') need('minDurationMinutes', 'Enter the shortest rental length');
    if (
      (rule.type === 'CUSTOMER' || rule.type === 'LONG_TERM') &&
      Number(rule.adjustmentPercent) > 0
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['adjustmentPercent'],
        message: 'This kind of rule is a discount: enter a negative percentage',
      });
    }
  })
  .transform((rule) => {
    // Keep only the conditions this type of rule reads.
    const c = rule.conditions;
    const conditions =
      rule.type === 'PEAK' || rule.type === 'OFF_PEAK'
        ? { daysOfWeek: c.daysOfWeek ?? [], startTime: c.startTime, endTime: c.endTime }
        : rule.type === 'WEEKEND'
          ? { daysOfWeek: c.daysOfWeek?.length ? c.daysOfWeek : [5, 6] }
          : rule.type === 'SEASONAL'
            ? { startDate: c.startDate, endDate: c.endDate }
            : rule.type === 'CUSTOMER'
              ? { customerTag: c.customerTag }
              : rule.type === 'LONG_TERM'
                ? { minDurationMinutes: c.minDurationMinutes }
                : {};
    return { ...rule, conditions };
  });
export type PricingRuleInput = z.infer<typeof pricingRuleSchema>;

export const pricingRuleQuerySchema = z.object({
  productId: uuid.optional(),
  categoryId: uuid.optional(),
});
export type PricingRuleQuery = z.infer<typeof pricingRuleQuerySchema>;

// ---------------------------------------------------------------------------
// Add-ons
// ---------------------------------------------------------------------------

export const addOnSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter a name').max(80),
    description: text(300),
    pricingType: z.enum(['FLAT', 'PER_HOUR', 'PER_DAY', 'PERCENT']),
    amount: moneySchema,
    isMandatory: z.boolean().default(false),
    categoryId: optionalId,
    productId: optionalId,
    isActive: z.boolean().default(true),
  })
  .refine(oneScope, oneScopeIssue)
  .refine((addOn) => addOn.pricingType !== 'PERCENT' || Number(addOn.amount) <= 100, {
    path: ['amount'],
    message: 'A percentage must be 100 or less',
  });
export type AddOnInput = z.infer<typeof addOnSchema>;

export const addOnQuerySchema = z.object({
  /** Only add-ons that can go with this product. */
  productId: uuid.optional(),
});
export type AddOnQuery = z.infer<typeof addOnQuerySchema>;

// ---------------------------------------------------------------------------
// Discount codes
// ---------------------------------------------------------------------------

const discountCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9_-]{2,31}$/, 'Use 3 to 32 letters, digits, hyphens, or underscores');

export const discountCodeSchema = z
  .object({
    code: discountCode,
    description: text(300),
    type: z.enum(['PERCENT', 'FIXED']),
    value: moneySchema.refine((value) => Number(value) > 0, 'Enter a value above 0'),
    minSubtotal: moneySchema.nullable().default(null),
    maxUses: z.number().int().min(1).max(1_000_000).nullable().default(null),
    validFrom: z.iso.datetime({ offset: true }).nullable().default(null),
    validTo: z.iso.datetime({ offset: true }).nullable().default(null),
    isActive: z.boolean().default(true),
  })
  .refine((code) => code.type !== 'PERCENT' || Number(code.value) <= 100, {
    path: ['value'],
    message: 'A percentage must be 100 or less',
  })
  .refine(
    (code) =>
      !code.validFrom || !code.validTo || Date.parse(code.validTo) > Date.parse(code.validFrom),
    { path: ['validTo'], message: 'Must be after the start' },
  );
export type DiscountCodeInput = z.infer<typeof discountCodeSchema>;

// ---------------------------------------------------------------------------
// Rental rules
// ---------------------------------------------------------------------------

const YEAR_MINUTES = 527_040;
const minutes = (max: number, min = 0) =>
  z.number().int().min(min).max(max).nullable().default(null);

export const rentalRuleValuesSchema = z
  .object({
    minDurationMinutes: minutes(YEAR_MINUTES, 1),
    maxDurationMinutes: minutes(YEAR_MINUTES * 5, 1),
    durationStepMinutes: minutes(43_200, 1),
    minLeadMinutes: minutes(YEAR_MINUTES),
    maxAdvanceDays: z.number().int().min(1).max(1825).nullable().default(null),
    preparationMinutes: minutes(10_080),
    cleaningMinutes: minutes(10_080),
    returnBufferMinutes: minutes(10_080),
    withinBusinessHours: z.boolean().nullable().default(null),
    depositType: z.enum(['NONE', 'FIXED', 'PERCENT']).nullable().default(null),
    depositValue: moneySchema.nullable().default(null),
    lateFeeGraceMinutes: minutes(10_080),
    lateFeeUnit: z.enum(['HOUR', 'DAY']).nullable().default(null),
    lateFeeAmount: moneySchema.nullable().default(null),
    lateFeeCap: moneySchema.nullable().default(null),
    cancellationTiers: z
      .array(
        z.object({
          hoursBefore: z.number().int().min(0).max(8760),
          refundPercent: z.number().int().min(0).max(100),
        }),
      )
      .max(6)
      .refine((tiers) => new Set(tiers.map((tier) => tier.hoursBefore)).size === tiers.length, {
        message: 'Each tier needs its own notice period',
      })
      .transform((tiers) => [...tiers].sort((a, b) => b.hoursBefore - a.hoursBefore))
      .nullable()
      .default(null),
    extensionAllowed: z.boolean().nullable().default(null),
  })
  .superRefine((rules, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    if (
      rules.minDurationMinutes !== null &&
      rules.maxDurationMinutes !== null &&
      rules.maxDurationMinutes < rules.minDurationMinutes
    ) {
      issue('maxDurationMinutes', 'Must be at least the shortest rental');
    }
    const charged = rules.depositType === 'FIXED' || rules.depositType === 'PERCENT';
    if (charged && rules.depositValue === null) issue('depositValue', 'Enter the deposit');
    if (!charged && rules.depositValue !== null) {
      issue('depositValue', 'Choose a deposit type first');
    }
    if (rules.depositType === 'PERCENT' && Number(rules.depositValue) > 100) {
      issue('depositValue', 'A percentage must be 100 or less');
    }
    if ((rules.lateFeeUnit === null) !== (rules.lateFeeAmount === null)) {
      issue('lateFeeAmount', 'Set the late fee and what it is charged per together');
    }
    if (rules.lateFeeCap !== null && rules.lateFeeAmount === null) {
      issue('lateFeeCap', 'Set a late fee before capping it');
    }
  });
export type RentalRuleValuesInput = z.infer<typeof rentalRuleValuesSchema>;

/** Rules for the business (no category, no product), one category, or one product. */
export const rentalRuleSetSchema = z
  .object({
    categoryId: optionalId,
    productId: optionalId,
    values: rentalRuleValuesSchema,
  })
  .refine(oneScope, oneScopeIssue);
export type RentalRuleSetInput = z.infer<typeof rentalRuleSetSchema>;

export const effectiveRulesQuerySchema = z.object({ productId: uuid });
export type EffectiveRulesQuery = z.infer<typeof effectiveRulesQuerySchema>;

// ---------------------------------------------------------------------------
// Blackout dates
// ---------------------------------------------------------------------------

export const blackoutSchema = z
  .object({
    startDate: localDate,
    endDate: localDate,
    reason: text(200),
    categoryId: optionalId,
    productId: optionalId,
    branchId: optionalId,
  })
  .refine(oneScope, oneScopeIssue)
  .refine((range) => range.endDate >= range.startDate, {
    path: ['endDate'],
    message: 'Must be on or after the first day',
  });
export type BlackoutInput = z.infer<typeof blackoutSchema>;

// ---------------------------------------------------------------------------
// Quotes
// ---------------------------------------------------------------------------

const MAX_QUOTE_MS = 5 * 366 * 24 * 60 * 60 * 1000;

export const quoteSchema = z
  .object({
    productId: uuid,
    variantId: optionalId,
    branchId: uuid,
    start: z.iso.datetime({ offset: true }),
    end: z.iso.datetime({ offset: true }),
    quantity: z.number().int().min(1).max(10_000).default(1),
    addOns: z
      .array(z.object({ addOnId: uuid, quantity: z.number().int().min(1).max(1000).default(1) }))
      .max(30)
      .default([])
      .refine((list) => new Set(list.map((item) => item.addOnId)).size === list.length, {
        message: 'Each add-on can be listed once',
      }),
    discountCode: z
      .string()
      .trim()
      .toUpperCase()
      .max(32)
      .nullable()
      .default(null)
      .transform((value) => (value === '' ? null : value)),
    /** The customer group, for customer-specific pricing. */
    customerTag: z
      .string()
      .trim()
      .max(40)
      .nullable()
      .default(null)
      .transform((value) => (value === '' ? null : value)),
  })
  .refine((quote) => Date.parse(quote.end) > Date.parse(quote.start), {
    path: ['end'],
    message: 'Must be after the start',
  })
  // Bounds the work a single quote can ask for.
  .refine((quote) => Date.parse(quote.end) - Date.parse(quote.start) <= MAX_QUOTE_MS, {
    path: ['end'],
    message: 'A rental can be at most five years long',
  });
export type QuoteInput = z.infer<typeof quoteSchema>;

// What a client sends: fields with defaults may be left out.
export type ProductRatesBody = z.input<typeof productRatesSchema>;
export type PricingRuleBody = z.input<typeof pricingRuleSchema>;
export type AddOnBody = z.input<typeof addOnSchema>;
export type DiscountCodeBody = z.input<typeof discountCodeSchema>;
export type RentalRuleSetBody = z.input<typeof rentalRuleSetSchema>;
export type BlackoutBody = z.input<typeof blackoutSchema>;
export type QuoteBody = z.input<typeof quoteSchema>;
