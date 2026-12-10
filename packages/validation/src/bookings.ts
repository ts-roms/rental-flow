import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';

const uuid = z.uuid();
const optionalId = uuid.nullable().default(null);
const text = (max: number) => z.string().trim().max(max).default('');
const instant = z.iso.datetime({ offset: true });
const isRealDate = (value: string) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine(isRealDate, 'Enter a real date');
const emptyAsNull = (value: string | null) => (value === '' ? null : value);

const DAY_MS = 24 * 60 * 60 * 1000;
/** The longest single booking: five years, as for quotes. */
const MAX_BOOKING_MS = 5 * 366 * DAY_MS;
/** The widest window a calendar or timeline request may cover. */
export const MAX_CALENDAR_DAYS = 93;

const endsAfterStart = (value: { startsAt: string; endsAt: string }) =>
  Date.parse(value.endsAt) > Date.parse(value.startsAt);
const endIssue = { path: ['endsAt'], message: 'The end must be after the start' };
const notTooLong = (value: { startsAt: string; endsAt: string }) =>
  Date.parse(value.endsAt) - Date.parse(value.startsAt) <= MAX_BOOKING_MS;
const lengthIssue = { path: ['endsAt'], message: 'A booking can be at most five years long' };

// --- Customers ---------------------------------------------------------------------

export const customerSchema = z
  .object({
    type: z.enum(['INDIVIDUAL', 'COMPANY']).default('INDIVIDUAL'),
    firstName: z.string().trim().min(1, 'Enter a first name').max(80),
    lastName: text(80),
    companyName: text(120),
    email: z
      .union([z.literal(''), z.email('Enter a valid email address').max(254)])
      .nullable()
      .default(null)
      .transform((value) => (value ? value.toLowerCase() : null)),
    phone: text(40),
    groupTag: z.string().trim().max(40).nullable().default(null).transform(emptyAsNull),
    status: z.enum(['ACTIVE', 'BLOCKED', 'ARCHIVED']).default('ACTIVE'),
    notes: text(2000),
  })
  .refine((customer) => customer.type !== 'COMPANY' || customer.companyName.length > 0, {
    path: ['companyName'],
    message: 'Enter the company name',
  });
export type CustomerInput = z.infer<typeof customerSchema>;
export type CustomerBody = z.input<typeof customerSchema>;

export const customerQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['ACTIVE', 'BLOCKED', 'ARCHIVED']).optional(),
});
export type CustomerQuery = z.infer<typeof customerQuerySchema>;
export type CustomerQueryInput = z.input<typeof customerQuerySchema>;

// --- Bookings ------------------------------------------------------------------------

const bookingItemSchema = z.object({
  productId: uuid,
  variantId: optionalId,
  quantity: z.number().int().min(1).max(10_000).default(1),
  /**
   * Particular assets or resources to book. Leave empty to let the system
   * choose. When given, there must be exactly `quantity` of them.
   */
  unitIds: z
    .array(uuid)
    .max(200)
    .default([])
    .refine((list) => new Set(list).size === list.length, {
      message: 'Each unit can be listed once',
    }),
  addOns: z
    .array(z.object({ addOnId: uuid, quantity: z.number().int().min(1).max(1000).default(1) }))
    .max(30)
    .default([])
    .refine((list) => new Set(list.map((item) => item.addOnId)).size === list.length, {
      message: 'Each add-on can be listed once',
    }),
});

const unitsMatchQuantity = (item: { unitIds: string[]; quantity: number }) =>
  item.unitIds.length === 0 || item.unitIds.length === item.quantity;

export const bookingCreateSchema = z
  .object({
    customerId: uuid,
    branchId: uuid,
    startsAt: instant,
    endsAt: instant,
    channel: z.enum(['STAFF', 'WALK_IN']).default('STAFF'),
    /** CONFIRMED books outright; PENDING holds the units until confirmed. */
    status: z.enum(['PENDING', 'CONFIRMED']).default('PENDING'),
    /** How long a PENDING booking holds its units. Leave out to hold until someone decides. */
    holdMinutes: z.number().int().min(5).max(43_200).nullable().default(null),
    discountCode: z
      .string()
      .trim()
      .toUpperCase()
      .max(32)
      .nullable()
      .default(null)
      .transform(emptyAsNull),
    customerNote: text(1000),
    /** Book even though the period breaks the rental rules. Needs bookings.manage. */
    overrideRules: z.boolean().default(false),
    items: z
      .array(
        bookingItemSchema.refine(unitsMatchQuantity, {
          path: ['unitIds'],
          message: 'Choose as many units as the quantity',
        }),
      )
      .min(1, 'Add at least one product')
      .max(20),
    /** Repeat the booking: the same times every day or week, `count` times in all. */
    repeat: z
      .object({ every: z.enum(['DAY', 'WEEK']), count: z.number().int().min(2).max(52) })
      .nullable()
      .default(null),
  })
  .refine(endsAfterStart, endIssue)
  .refine(notTooLong, lengthIssue)
  .refine(
    (booking) =>
      new Set(booking.items.map((item) => `${item.productId}:${item.variantId ?? ''}`)).size ===
      booking.items.length,
    { path: ['items'], message: 'List each product once and set its quantity' },
  );
export type BookingCreateInput = z.infer<typeof bookingCreateSchema>;
export type BookingCreateBody = z.input<typeof bookingCreateSchema>;

const BOOKING_STATUS = [
  'DRAFT',
  'PENDING',
  'CONFIRMED',
  'CHECKED_OUT',
  'COMPLETED',
  'CANCELLED',
  'REJECTED',
  'EXPIRED',
  'NO_SHOW',
] as const;

export const bookingQuerySchema = paginationQuerySchema
  .extend({
    status: z.enum(BOOKING_STATUS).optional(),
    branchId: uuid.optional(),
    customerId: uuid.optional(),
    productId: uuid.optional(),
    /** Only bookings that overlap this window. Give both or neither. */
    from: instant.optional(),
    to: instant.optional(),
  })
  .refine((query) => (query.from === undefined) === (query.to === undefined), {
    path: ['to'],
    message: 'Give both ends of the window',
  })
  .refine((query) => !query.from || !query.to || Date.parse(query.to) > Date.parse(query.from), {
    path: ['to'],
    message: 'The end must be after the start',
  });
export type BookingQuery = z.infer<typeof bookingQuerySchema>;
export type BookingQueryInput = z.input<typeof bookingQuerySchema>;

/** For confirm, reject, cancel, and no-show. */
export const bookingDecisionSchema = z.object({ reason: text(500) });
export type BookingDecisionInput = z.infer<typeof bookingDecisionSchema>;
export type BookingDecisionBody = z.input<typeof bookingDecisionSchema>;

export const bookingRescheduleSchema = z
  .object({
    startsAt: instant,
    endsAt: instant,
    overrideRules: z.boolean().default(false),
    reason: text(500),
  })
  .refine(endsAfterStart, endIssue)
  .refine(notTooLong, lengthIssue);
export type BookingRescheduleInput = z.infer<typeof bookingRescheduleSchema>;
export type BookingRescheduleBody = z.input<typeof bookingRescheduleSchema>;

export const bookingNoteSchema = z.object({
  body: z.string().trim().min(1, 'Write a note').max(2000),
});
export type BookingNoteInput = z.infer<typeof bookingNoteSchema>;

// --- Availability --------------------------------------------------------------------

export const availabilityQuerySchema = z
  .object({
    productId: uuid,
    variantId: uuid.optional(),
    branchId: uuid,
    startsAt: instant,
    endsAt: instant,
    quantity: z.coerce.number().int().min(1).max(10_000).default(1),
    /** Leave this booking's own units out of the count, when rescheduling it. */
    excludeBookingId: uuid.optional(),
  })
  .refine(endsAfterStart, endIssue)
  .refine(notTooLong, lengthIssue);
export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>;
export type AvailabilityQueryInput = z.input<typeof availabilityQuerySchema>;

export const slotsQuerySchema = z.object({
  productId: uuid,
  branchId: uuid,
  /** A calendar date at the branch. */
  date: localDate,
});
export type SlotsQuery = z.infer<typeof slotsQuerySchema>;

const window = z
  .object({ from: instant, to: instant })
  .refine((value) => Date.parse(value.to) > Date.parse(value.from), {
    path: ['to'],
    message: 'The end must be after the start',
  })
  .refine((value) => Date.parse(value.to) - Date.parse(value.from) <= MAX_CALENDAR_DAYS * DAY_MS, {
    path: ['to'],
    message: `Ask for at most ${MAX_CALENDAR_DAYS} days at a time`,
  });

export const timelineQuerySchema = z
  .object({ branchId: uuid, productId: uuid.optional() })
  .and(window);
export type TimelineQuery = z.infer<typeof timelineQuerySchema>;
export type TimelineQueryInput = z.input<typeof timelineQuerySchema>;

export const blockSchema = z
  .object({
    assetId: optionalId,
    resourceId: optionalId,
    startsAt: instant,
    endsAt: instant,
    reason: z.string().trim().min(2, 'Say why the time is blocked').max(200),
  })
  .refine((block) => (block.assetId === null) !== (block.resourceId === null), {
    path: ['resourceId'],
    message: 'Choose one asset or one resource',
  })
  .refine(endsAfterStart, endIssue)
  .refine(notTooLong, lengthIssue);
export type BlockInput = z.infer<typeof blockSchema>;
export type BlockBody = z.input<typeof blockSchema>;

export const blockQuerySchema = z.object({
  branchId: uuid.optional(),
  /** Only blocks that end after this moment. Defaults to now. */
  after: instant.optional(),
});
export type BlockQuery = z.infer<typeof blockQuerySchema>;
