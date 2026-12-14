import { FEATURE_KEYS, WEEKDAYS, type FeatureKey } from '@rentflow/types';
import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';

const uuid = z.uuid();

/** A non-negative amount with at most two decimals, as a string. Never a float. */
export const moneySchema = z
  .string()
  .trim()
  .regex(/^\d{1,9}(\.\d{1,2})?$/, 'Enter an amount such as 1999 or 1999.00');

/** A percentage from 0 to 100 with at most two decimals, as a string. */
export const percentSchema = z
  .string()
  .trim()
  .regex(/^\d{1,3}(\.\d{1,2})?$/, 'Enter a percentage such as 12 or 12.5')
  .refine((value) => Number(value) <= 100, { message: 'Must be 100 or less' });

export const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Use a three-letter currency code such as PHP');

/** An IANA timezone name that this runtime recognises. */
export const timezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine(
    (value) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: value });
        return true;
      } catch {
        return false;
      }
    },
    { message: 'Unknown timezone' },
  );

const optionalText = (max: number) => z.string().trim().max(max).default('');
const optionalEmail = z
  .union([z.literal(''), z.email('Enter a valid email address')])
  .default('')
  .transform((value) => value.trim().toLowerCase());
const phone = z
  .string()
  .trim()
  .max(30)
  .regex(/^[0-9+()\-\s]*$/, 'Use digits, spaces, and + ( ) - only')
  .default('');
const limit = z.number().int().min(1).max(1_000_000).nullable();
const allowance = z.number().int().min(0).max(100_000_000).nullable();

// ---------------------------------------------------------------------------
// Business profile and settings
// ---------------------------------------------------------------------------

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time such as 09:00');
const dayHours = z
  .object({ open: time, close: time })
  .refine((value) => value.close > value.open, {
    path: ['close'],
    message: 'Closing time must be after opening time',
  })
  .nullable();

export const businessHoursSchema = z.object(
  Object.fromEntries(WEEKDAYS.map((day) => [day, dayHours])) as Record<
    (typeof WEEKDAYS)[number],
    typeof dayHours
  >,
);

export const updateBusinessProfileSchema = z.object({
  name: z.string().trim().min(2, 'Enter your business name').max(120),
  currency: currencySchema,
  timezone: timezoneSchema,
  legalName: optionalText(160),
  contactEmail: optionalEmail,
  contactPhone: phone,
  addressLine: optionalText(200),
  city: optionalText(80),
  province: optionalText(80),
  postalCode: optionalText(12),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'Use a two-letter country code such as PH'),
  taxRegistrationNo: optionalText(40),
  taxRate: percentSchema,
  taxInclusive: z.boolean(),
  businessHours: businessHoursSchema,
  bookingPolicy: optionalText(5000),
  rentalPolicy: optionalText(5000),
  cancellationPolicy: optionalText(5000),
  /** Left out: stays as it is. */
  handoverPayment: z.enum(['NONE', 'DEPOSIT', 'FULL']).optional(),
});
export type UpdateBusinessProfileInput = z.infer<typeof updateBusinessProfileSchema>;

export const signInRulesSchema = z.object({
  singleSession: z.boolean(),
  /** Null turns the idle time-out off. */
  idleTimeoutSeconds: z
    .number()
    .int()
    .min(30, 'Use at least 30 seconds')
    .max(86_400, 'Use at most 24 hours')
    .nullable(),
});
export type SignInRulesInput = z.infer<typeof signInRulesSchema>;

export const createHolidaySchema = z.object({
  date: z.iso.date('Choose a date'),
  name: z.string().trim().min(1, 'Enter a name').max(80),
  branchId: uuid.nullable().default(null),
});
export type CreateHolidayInput = z.infer<typeof createHolidaySchema>;

// ---------------------------------------------------------------------------
// Branches
// ---------------------------------------------------------------------------

export const branchSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9-]{0,19}$/, 'Use up to 20 letters, numbers, or hyphens'),
  name: z.string().trim().min(2, 'Enter a branch name').max(80),
  phone,
  email: optionalEmail,
  addressLine: optionalText(200),
  city: optionalText(80),
  province: optionalText(80),
  postalCode: optionalText(12),
  timezone: timezoneSchema.nullable().default(null),
});
export type BranchInput = z.infer<typeof branchSchema>;

export const updateBranchStatusSchema = z.object({ status: z.enum(['ACTIVE', 'INACTIVE']) });
export type UpdateBranchStatusInput = z.infer<typeof updateBranchStatusSchema>;

export const updateMemberBranchesSchema = z.object({
  /** Empty means the member may work in every branch. */
  branchIds: z
    .array(uuid)
    .max(200)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'Duplicate branches' }),
});
export type UpdateMemberBranchesInput = z.infer<typeof updateMemberBranchesSchema>;

// ---------------------------------------------------------------------------
// Tenant billing
// ---------------------------------------------------------------------------

const interval = z.enum(['MONTHLY', 'ANNUAL']);

export const changePlanSchema = z.object({ planId: uuid, interval });
export type ChangePlanInput = z.infer<typeof changePlanSchema>;

// ---------------------------------------------------------------------------
// Platform administration
// ---------------------------------------------------------------------------

export const planSchema = z.object({
  key: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9_]{1,40}$/, 'Use capital letters, numbers, and underscores'),
  name: z.string().trim().min(2).max(60),
  description: optionalText(300),
  currency: currencySchema,
  monthlyPrice: moneySchema.nullable(),
  annualPrice: moneySchema.nullable(),
  trialDays: z.number().int().min(0).max(365),
  maxUsers: limit,
  maxBranches: limit,
  maxStorageMb: allowance,
  maxBookingsPerMonth: allowance,
  maxBusinessTypes: allowance,
  features: z
    .array(z.enum(FEATURE_KEYS as [FeatureKey, ...FeatureKey[]]))
    .refine((keys) => new Set(keys).size === keys.length, { message: 'Duplicate features' }),
  isPublic: z.boolean(),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0).max(1000),
});
export type PlanInput = z.infer<typeof planSchema>;

export const platformTenantQuerySchema = paginationQuerySchema
  .pick({ page: true, pageSize: true })
  .extend({
    q: z.string().trim().max(80).optional(),
    status: z.enum(['PENDING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED']).optional(),
  });
export type PlatformTenantQuery = z.infer<typeof platformTenantQuerySchema>;

export const suspendTenantSchema = z.object({
  reason: z.string().trim().min(3, 'Give a reason').max(300),
});
export type SuspendTenantInput = z.infer<typeof suspendTenantSchema>;

/** The most extra main categories one subscription can hold. */
export const MAX_EXTRA_CATEGORIES = 50;

/** A business sets how many extra main categories it pays for. */
export const extraCategoriesSchema = z.object({
  count: z
    .number({ error: 'Enter a whole number' })
    .int('Enter a whole number')
    .min(0, 'Enter zero or more')
    .max(MAX_EXTRA_CATEGORIES, `At most ${MAX_EXTRA_CATEGORIES} extra categories`),
});
export type ExtraCategoriesInput = z.infer<typeof extraCategoriesSchema>;

/** An administrator's direct change to a tenant's subscription. */
export const adminSubscriptionSchema = z.object({
  planId: uuid,
  interval,
  extraUsers: z.number().int().min(0).max(100_000),
  extraBranches: z.number().int().min(0).max(100_000),
  extraBusinessTypes: z.number().int().min(0).max(MAX_EXTRA_CATEGORIES).default(0),
  extraStorageMb: z.number().int().min(0).max(100_000_000),
  /** Extends or shortens a trial. Only allowed while the subscription is trialing. */
  trialEndsAt: z.iso.datetime().nullable().default(null),
});
export type AdminSubscriptionInput = z.infer<typeof adminSubscriptionSchema>;

export const platformInvoiceQuerySchema = paginationQuerySchema
  .pick({ page: true, pageSize: true })
  .extend({
    status: z.enum(['OPEN', 'PAID', 'VOID']).optional(),
    overdue: z.enum(['true', 'false']).optional(),
    tenantId: uuid.optional(),
  });
export type PlatformInvoiceQuery = z.infer<typeof platformInvoiceQuerySchema>;

export const recordPaymentSchema = z.object({
  amount: moneySchema.refine((value) => Number(value) > 0, { message: 'Enter an amount above 0' }),
  method: z.enum(['CASH', 'BANK_TRANSFER', 'GATEWAY', 'OTHER']),
  reference: z.string().trim().max(120).default(''),
  notes: z.string().trim().max(500).default(''),
  receivedAt: z.iso.datetime(),
  /** Generated once per payment by the client; a retry with the same key records nothing new. */
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,80}$/),
});
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;

export const voidInvoiceSchema = z.object({
  reason: z.string().trim().min(3, 'Give a reason').max(300),
});
export type VoidInvoiceInput = z.infer<typeof voidInvoiceSchema>;

export const platformSettingsSchema = z.object({
  tenantApprovalRequired: z.boolean(),
  defaultPlanKey: z.string().trim().min(1).max(41),
  invoiceDueDays: z.number().int().min(0).max(90),
  gracePeriodDays: z.number().int().min(0).max(90),
  taxRate: percentSchema,
  trialArchiveDays: z.number().int().min(0).max(90),
  trialPurgeDays: z.number().int().min(1).max(365),
  demoPrices: z.boolean(),
  extraCategoryPrice: moneySchema.nullable(),
});
export type PlatformSettingsInput = z.infer<typeof platformSettingsSchema>;

export const platformAuditQuerySchema = paginationQuerySchema
  .pick({ page: true, pageSize: true })
  .extend({
    action: z.string().trim().max(80).optional(),
    tenantId: uuid.optional(),
  });
export type PlatformAuditQuery = z.infer<typeof platformAuditQuerySchema>;

// --- Licence (on-premises) ----------------------------------------------------

/** The text of a licence file. Verified by the API; only its size is checked here. */
export const installLicenceSchema = z.object({
  licence: z
    .string()
    .trim()
    .min(1, 'Choose a licence file or paste its text.')
    .max(16_384, 'This is too large to be a licence file.'),
});
export type InstallLicenceInput = z.infer<typeof installLicenceSchema>;
