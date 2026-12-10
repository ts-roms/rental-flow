import { z } from 'zod';
import {
  PASSWORD_CONTAINS_EMAIL_MESSAGE,
  emailSchema,
  passwordContainsEmailName,
  passwordSchema,
} from './auth.js';
import { paginationQuerySchema } from './pagination.js';

const uuid = z.uuid();
const optionalId = uuid.nullable().default(null);
const text = (max: number) => z.string().trim().max(max).default('');
const instant = z.iso.datetime({ offset: true });
const emptyAsNull = (value: string | null) => (value === '' ? null : value);
const personName = z.string().trim().min(1, 'Required').max(80);
const phone = z
  .string()
  .trim()
  .max(30)
  .regex(/^[0-9+()\-\s]*$/, 'Use digits, spaces, and + ( ) - only');
const isRealDate = (value: string) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine(isRealDate, 'Enter a real date');

const DAY_MS = 24 * 60 * 60 * 1000;
/** The longest booking a customer can make online. Longer ones go through staff. */
export const MAX_ONLINE_BOOKING_DAYS = 366;

const endsAfterStart = (value: { startsAt: string; endsAt: string }) =>
  Date.parse(value.endsAt) > Date.parse(value.startsAt);
const endIssue = { path: ['endsAt'], message: 'The end must be after the start' };
const notTooLong = (value: { startsAt: string; endsAt: string }) =>
  Date.parse(value.endsAt) - Date.parse(value.startsAt) <= MAX_ONLINE_BOOKING_DAYS * DAY_MS;
const lengthIssue = {
  path: ['endsAt'],
  message: 'For a rental longer than a year, contact the business',
};

/**
 * The business in the address. Only shape is checked here: an address that
 * could never be a business is simply not found.
 */
export const storeSlugParamSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]([a-z0-9-]{1,61})[a-z0-9]$/);

export const productSlugParamSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]([a-z0-9-]{0,118})[a-z0-9]$|^[a-z0-9]$/);

// --- What the business sets up -----------------------------------------------------

export const storefrontSettingsSchema = z.object({
  enabled: z.boolean(),
  tagline: text(140),
  about: text(5000),
  onlineBookingEnabled: z.boolean(),
  onlineHoldMinutes: z
    .number()
    .int()
    .min(15, 'Hold for at least 15 minutes')
    .max(10_080, 'Hold for at most 7 days'),
  paymentInstructions: text(2000),
});
export type StorefrontSettingsInput = z.infer<typeof storefrontSettingsSchema>;
export type StorefrontSettingsBody = z.input<typeof storefrontSettingsSchema>;

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

export const storeImageUploadSchema = z
  .object({
    kind: z.enum(['LOGO', 'BANNER', 'PRODUCT']),
    productId: optionalId,
    fileName: z
      .string()
      .trim()
      .min(1, 'Name the file')
      .max(200)
      // No path separators or control characters.
      // eslint-disable-next-line no-control-regex -- control characters are what is refused
      .regex(/^[^\\/\u0000-\u001f]+$/, 'The file name has characters that are not allowed'),
    mimeType: z.enum(IMAGE_TYPES, { message: 'Use a PNG, JPEG or WebP picture' }),
    sizeBytes: z
      .number()
      .int()
      .min(1, 'The file is empty')
      .max(IMAGE_MAX_BYTES, 'Pictures can be at most 5 MB'),
    altText: text(200),
  })
  .refine((image) => (image.kind === 'PRODUCT') === (image.productId !== null), {
    path: ['productId'],
    message: 'A product picture needs its product, and only a product picture has one',
  });
export type StoreImageUploadInput = z.infer<typeof storeImageUploadSchema>;
export type StoreImageUploadBody = z.input<typeof storeImageUploadSchema>;

export const storeImageUpdateSchema = z.object({
  altText: text(200),
  sortOrder: z.number().int().min(0).max(1000),
});
export type StoreImageUpdateInput = z.infer<typeof storeImageUpdateSchema>;

export const storeImageQuerySchema = z.object({ productId: uuid });
export type StoreImageQuery = z.infer<typeof storeImageQuerySchema>;

/** A host name such as "rentals.example.com". No scheme, port, or path. */
export const domainNameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(
    /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
    'Enter a domain such as rentals.example.com, without https:// or a path',
  );

export const tenantDomainSchema = z.object({ domain: domainNameSchema });
export type TenantDomainInput = z.infer<typeof tenantDomainSchema>;

/** A Host header: a domain, optionally with a port. */
export const hostQuerySchema = z.object({
  host: z
    .string()
    .trim()
    .toLowerCase()
    .max(260)
    .transform((value) => value.replace(/:\d{1,5}$/, ''))
    .pipe(domainNameSchema),
});
export type HostQuery = z.infer<typeof hostQuerySchema>;

// --- The public site ---------------------------------------------------------------

export const storeProductQuerySchema = paginationQuerySchema
  .pick({ page: true, pageSize: true })
  .extend({
    q: z.string().trim().max(80).optional(),
    /** A category's slug. Products of its sub-categories are included. */
    category: z.string().trim().toLowerCase().max(120).optional(),
    branchId: uuid.optional(),
    sort: z.enum(['name', 'newest', 'price_asc', 'price_desc']).default('name'),
  });
export type StoreProductQuery = z.infer<typeof storeProductQuerySchema>;
export type StoreProductQueryInput = z.input<typeof storeProductQuerySchema>;

export const storeAvailabilityQuerySchema = z
  .object({
    productId: uuid,
    variantId: uuid.optional(),
    branchId: uuid,
    startsAt: instant,
    endsAt: instant,
    quantity: z.coerce.number().int().min(1).max(1000).default(1),
  })
  .refine(endsAfterStart, endIssue)
  .refine(notTooLong, lengthIssue);
export type StoreAvailabilityQuery = z.infer<typeof storeAvailabilityQuerySchema>;
export type StoreAvailabilityQueryInput = z.input<typeof storeAvailabilityQuerySchema>;

export const storeCalendarQuerySchema = z.object({
  productId: uuid,
  variantId: uuid.optional(),
  branchId: uuid,
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM'),
});
export type StoreCalendarQuery = z.infer<typeof storeCalendarQuerySchema>;

export const storeSlotsQuerySchema = z.object({
  productId: uuid,
  branchId: uuid,
  date: localDate,
});
export type StoreSlotsQuery = z.infer<typeof storeSlotsQuerySchema>;

const addOnChoices = z
  .array(z.object({ addOnId: uuid, quantity: z.number().int().min(1).max(100).default(1) }))
  .max(20)
  .default([])
  .refine((list) => new Set(list.map((item) => item.addOnId)).size === list.length, {
    message: 'Each add-on can be listed once',
  });

const discountCode = z
  .string()
  .trim()
  .toUpperCase()
  .max(32)
  .nullable()
  .default(null)
  .transform(emptyAsNull);

/**
 * A price for a visitor. There is no customer group here: that is read from
 * the signed-in customer's record, never from the request.
 */
export const storeQuoteSchema = z
  .object({
    productId: uuid,
    variantId: optionalId,
    branchId: uuid,
    startsAt: instant,
    endsAt: instant,
    quantity: z.number().int().min(1).max(1000).default(1),
    addOns: addOnChoices,
    discountCode,
  })
  .refine(endsAfterStart, endIssue)
  .refine(notTooLong, lengthIssue);
export type StoreQuoteInput = z.infer<typeof storeQuoteSchema>;
export type StoreQuoteBody = z.input<typeof storeQuoteSchema>;

// --- Customer accounts ---------------------------------------------------------------

export const customerRegisterSchema = z
  .object({
    firstName: personName,
    lastName: personName,
    email: emailSchema,
    phone: phone.min(7, 'Enter a phone number the business can reach you on'),
    password: passwordSchema,
    acceptTerms: z.literal(true, { message: 'Accept the terms to continue' }),
  })
  .refine((account) => !passwordContainsEmailName(account.password, account.email), {
    path: ['password'],
    message: PASSWORD_CONTAINS_EMAIL_MESSAGE,
  });
export type CustomerRegisterInput = z.infer<typeof customerRegisterSchema>;

/** For someone who already has a RentFlow sign-in and is new to this business. */
export const customerJoinSchema = z.object({
  phone: phone.min(7, 'Enter a phone number the business can reach you on'),
  acceptTerms: z.literal(true, { message: 'Accept the terms to continue' }),
});
export type CustomerJoinInput = z.infer<typeof customerJoinSchema>;

export const portalProfileSchema = z.object({
  firstName: personName,
  lastName: text(80),
  companyName: text(120),
  phone: phone.min(7, 'Enter a phone number the business can reach you on'),
});
export type PortalProfileInput = z.infer<typeof portalProfileSchema>;

export const portalAddressSchema = z.object({
  label: text(40),
  addressLine: z.string().trim().min(1, 'Enter the street address').max(200),
  city: text(80),
  province: text(80),
  postalCode: text(12),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'Use a two-letter country code such as PH')
    .default('PH'),
  isDefault: z.boolean().default(false),
});
export type PortalAddressInput = z.infer<typeof portalAddressSchema>;
export type PortalAddressBody = z.input<typeof portalAddressSchema>;

// --- Booking online ------------------------------------------------------------------

const onlineItem = z.object({
  productId: uuid,
  variantId: optionalId,
  quantity: z.number().int().min(1).max(1000).default(1),
  addOns: addOnChoices,
});

/**
 * What a customer may ask for. Status, channel, hold time, particular units
 * and rule overrides are decided by the server and cannot be sent.
 */
export const onlineBookingSchema = z
  .strictObject({
    branchId: uuid,
    startsAt: instant,
    endsAt: instant,
    items: z
      .array(onlineItem)
      .min(1, 'Choose at least one product')
      .max(10)
      .refine(
        (items) =>
          new Set(items.map((item) => `${item.productId}:${item.variantId ?? ''}`)).size ===
          items.length,
        { message: 'List each product once and set its quantity' },
      ),
    discountCode,
    customerNote: text(1000),
    acceptPolicies: z.literal(true, { message: 'Accept the policies to continue' }),
  })
  .refine(endsAfterStart, endIssue)
  .refine(notTooLong, lengthIssue);
export type OnlineBookingInput = z.infer<typeof onlineBookingSchema>;
export type OnlineBookingBody = z.input<typeof onlineBookingSchema>;

export const portalBookingQuerySchema = paginationQuerySchema
  .pick({ page: true, pageSize: true })
  .extend({
    /** upcoming: not started and still alive; active: out now; past: everything else. */
    view: z.enum(['all', 'upcoming', 'active', 'past']).default('all'),
  });
export type PortalBookingQuery = z.infer<typeof portalBookingQuerySchema>;
export type PortalBookingQueryInput = z.input<typeof portalBookingQuerySchema>;

export const portalCancelSchema = z.object({ reason: text(500) });
export type PortalCancelInput = z.infer<typeof portalCancelSchema>;

export const portalRequestSchema = z
  .object({
    type: z.enum(['CANCELLATION', 'RESCHEDULE', 'EXTENSION', 'SUPPORT']),
    bookingId: optionalId,
    message: z.string().trim().min(5, 'Say what you need').max(2000),
    requestedStartsAt: instant.nullable().default(null),
    requestedEndsAt: instant.nullable().default(null),
  })
  .refine((request) => request.type === 'SUPPORT' || request.bookingId !== null, {
    path: ['bookingId'],
    message: 'Choose the booking this is about',
  })
  .refine(
    (request) =>
      request.type !== 'RESCHEDULE' ||
      (request.requestedStartsAt !== null && request.requestedEndsAt !== null),
    { path: ['requestedStartsAt'], message: 'Give the new start and end' },
  )
  .refine((request) => request.type !== 'EXTENSION' || request.requestedEndsAt !== null, {
    path: ['requestedEndsAt'],
    message: 'Give the new return time',
  })
  .refine(
    (request) =>
      request.requestedStartsAt === null ||
      request.requestedEndsAt === null ||
      Date.parse(request.requestedEndsAt) > Date.parse(request.requestedStartsAt),
    { path: ['requestedEndsAt'], message: 'The end must be after the start' },
  );
export type PortalRequestInput = z.infer<typeof portalRequestSchema>;
export type PortalRequestBody = z.input<typeof portalRequestSchema>;

// --- Requests, as staff handle them ----------------------------------------------------

export const customerRequestQuerySchema = paginationQuerySchema
  .pick({ page: true, pageSize: true })
  .extend({
    status: z.enum(['OPEN', 'RESOLVED', 'DECLINED', 'WITHDRAWN']).optional(),
    type: z.enum(['CANCELLATION', 'RESCHEDULE', 'EXTENSION', 'SUPPORT']).optional(),
    bookingId: uuid.optional(),
    customerId: uuid.optional(),
  });
export type CustomerRequestQuery = z.infer<typeof customerRequestQuerySchema>;
export type CustomerRequestQueryInput = z.input<typeof customerRequestQuerySchema>;

export const customerRequestAnswerSchema = z.object({
  outcome: z.enum(['RESOLVED', 'DECLINED']),
  response: z.string().trim().min(2, 'Write an answer for the customer').max(2000),
});
export type CustomerRequestAnswerInput = z.infer<typeof customerRequestAnswerSchema>;
