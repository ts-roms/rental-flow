import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';

const uuid = z.uuid();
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
/** A positive amount of money with at most two decimal places, as text. */
const money = z
  .string()
  .trim()
  .regex(/^\d{1,9}(\.\d{1,2})?$/, 'Enter an amount such as 1500 or 1500.50');
const positiveMoney = money.refine((value) => Number(value) > 0, 'Enter an amount above 0');
const condition = z.enum(['NEW', 'EXCELLENT', 'GOOD', 'FAIR', 'POOR', 'DAMAGED']);

// --- Documents -----------------------------------------------------------------------

export const UPLOAD_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

/** Photographs are pictures; the other kinds may also be PDFs. */
const IMAGE_ONLY: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];

export const uploadRequestSchema = z
  .object({
    kind: z.enum(['INSPECTION_PHOTO', 'BOOKING_ATTACHMENT', 'CUSTOMER_DOCUMENT']),
    bookingId: uuid.optional(),
    customerId: uuid.optional(),
    fileName: z
      .string()
      .trim()
      .min(1, 'Give the file a name')
      .max(200)
      // No path separators or control characters: the name is only ever a label.
      .refine(
        (name) => ![...name].some((char) => char === '/' || char === '\\' || char < ' '),
        'The name cannot contain slashes or line breaks',
      ),
    mimeType: z.enum(UPLOAD_MIME_TYPES, 'Upload a JPEG, PNG, or WebP picture, or a PDF'),
    sizeBytes: z
      .number()
      .int()
      .min(1, 'The file is empty')
      .max(100 * 1024 * 1024),
  })
  .superRefine((value, context) => {
    const forCustomer = value.kind === 'CUSTOMER_DOCUMENT';
    if (forCustomer && !value.customerId) {
      context.addIssue({ code: 'custom', path: ['customerId'], message: 'Choose the customer' });
    }
    if (!forCustomer && !value.bookingId) {
      context.addIssue({ code: 'custom', path: ['bookingId'], message: 'Choose the booking' });
    }
    if (forCustomer ? value.bookingId : value.customerId) {
      context.addIssue({
        code: 'custom',
        path: [forCustomer ? 'bookingId' : 'customerId'],
        message: 'A file belongs to a booking or to a customer, not both',
      });
    }
    if (value.kind === 'INSPECTION_PHOTO' && !IMAGE_ONLY.includes(value.mimeType)) {
      context.addIssue({
        code: 'custom',
        path: ['mimeType'],
        message: 'A photograph must be a picture',
      });
    }
  });
export type UploadRequestInput = z.infer<typeof uploadRequestSchema>;

export const documentQuerySchema = z.object({
  bookingId: uuid,
  kind: z.enum(['CONTRACT', 'INSPECTION_PHOTO', 'BOOKING_ATTACHMENT']).optional(),
});
export type DocumentQuery = z.infer<typeof documentQuerySchema>;

export const customerDocumentSchema = z.object({
  documentId: uuid,
  type: z.enum(['GOVERNMENT_ID', 'DRIVERS_LICENSE', 'PASSPORT', 'PROOF_OF_ADDRESS', 'OTHER']),
  label: text(80),
  /** Only a reminder such as the last four characters; never the whole number. */
  referenceHint: z.string().trim().max(8, 'Keep only the last few characters').default(''),
  expiresOn: localDate.nullable().default(null),
});
export type CustomerDocumentInput = z.infer<typeof customerDocumentSchema>;

// --- Rental agreements ------------------------------------------------------------------

export const contractTemplateSchema = z.object({
  name: z.string().trim().min(1, 'Give the wording a name').max(80),
  body: z
    .string()
    .trim()
    .min(50, 'The agreement is too short to be useful')
    .max(20_000, 'Keep the agreement under 20,000 characters'),
});
export type ContractTemplateInput = z.infer<typeof contractTemplateSchema>;

export const contractIssueSchema = z.object({
  /** Replace an agreement the customer has already acknowledged. Needs `rentals.manage`. */
  replaceAcknowledged: z.boolean().default(false),
});
export type ContractIssueInput = z.infer<typeof contractIssueSchema>;

export const contractAcknowledgeSchema = z.object({
  signerName: z.string().trim().min(2, 'Enter the name of the person who agreed').max(120),
  method: z.enum(['IN_PERSON', 'REMOTE']).default('IN_PERSON'),
  note: text(300),
});
export type ContractAcknowledgeInput = z.infer<typeof contractAcknowledgeSchema>;

// --- Inspections ---------------------------------------------------------------------------

export const readingsSchema = z
  .object({
    odometer: z.number().int().min(0).max(9_999_999).optional(),
    fuelPercent: z.number().int().min(0).max(100).optional(),
    accessories: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .default({});
export type ReadingsInput = z.infer<typeof readingsSchema>;

const checklist = z
  .array(
    z.object({
      label: z.string().trim().min(1, 'Name what was checked').max(120),
      result: z.enum(['OK', 'ISSUE', 'NOT_APPLICABLE']),
      notes: text(300),
    }),
  )
  .max(40)
  .default([]);

const photoIds = z
  .array(uuid)
  .max(20, 'At most 20 photographs per unit')
  .refine((ids) => new Set(ids).size === ids.length, 'A photograph is listed twice')
  .default([]);

const unitInspection = {
  readings: readingsSchema,
  /** The condition seen. Leave out to keep what is on record. Assets only. */
  condition: condition.optional(),
  checklist,
  photoIds,
  notes: text(1000),
};

// --- Check-out --------------------------------------------------------------------------------

export const checkOutSchema = z.object({
  bookingId: uuid,
  /** Hand over although no agreement has been acknowledged. Needs `rentals.manage`. */
  withoutContract: z.boolean().default(false),
  /** Hand over although the payment the business asks for first has not been made. Needs `rentals.manage`. */
  withoutPayment: z.boolean().default(false),
  notes: text(1000),
  /** Optional detail per unit, by allocation. Units left out go out with nothing recorded. */
  units: z
    .array(z.object({ allocationId: uuid, ...unitInspection }))
    .max(200)
    .refine(
      (units) => new Set(units.map((unit) => unit.allocationId)).size === units.length,
      'A unit is listed twice',
    )
    .default([]),
});
export type CheckOutInput = z.infer<typeof checkOutSchema>;

// --- During the rental ---------------------------------------------------------------------------

export const rentalExtendSchema = z.object({
  newDueAt: instant,
  reason: text(300),
});
export type RentalExtendInput = z.infer<typeof rentalExtendSchema>;

export const rentalChargeSchema = z.object({
  type: z.enum(['SERVICE', 'DAMAGE', 'MISSING_ITEM']),
  description: z.string().trim().min(3, 'Say what the charge is for').max(200),
  amount: positiveMoney,
});
export type RentalChargeInput = z.infer<typeof rentalChargeSchema>;

export const chargeWaiveSchema = z.object({
  reason: z.string().trim().min(3, 'Give a reason').max(300),
});
export type ChargeWaiveInput = z.infer<typeof chargeWaiveSchema>;

// --- Check-in --------------------------------------------------------------------------------------

const damage = z.object({
  severity: z.enum(['MINOR', 'MODERATE', 'MAJOR', 'TOTAL_LOSS']),
  description: z.string().trim().min(3, 'Describe the damage').max(500),
  estimatedCost: money.nullable().default(null),
  /** What the customer is charged for it. Leave out to charge nothing now. */
  chargeAmount: positiveMoney.nullable().default(null),
});

export const checkInSchema = z
  .object({
    /** When the units came back. Leave out for now. An earlier time needs `rentals.manage`. */
    returnedAt: instant.optional(),
    notes: text(1000),
    /** Charge no late fee. Needs `rentals.manage` and a reason. */
    waiveLateFee: z.boolean().default(false),
    waiveReason: text(300),
    /** One entry per rental item. Every item of the rental must be listed. */
    items: z
      .array(
        z.object({
          rentalItemId: uuid,
          ...unitInspection,
          /** Counted stock only. */
          quantityDamaged: z.number().int().min(0).default(0),
          quantityMissing: z.number().int().min(0).default(0),
          /** What to charge for the missing units or accessories, in total. */
          missingCharge: positiveMoney.nullable().default(null),
          damages: z.array(damage).max(20).default([]),
          /** Assets only: whether the unit can go straight back out. */
          assetStatus: z.enum(['AVAILABLE', 'MAINTENANCE', 'DAMAGED', 'LOST']).default('AVAILABLE'),
        }),
      )
      .min(1, 'List what came back')
      .max(200)
      .refine(
        (items) => new Set(items.map((item) => item.rentalItemId)).size === items.length,
        'An item is listed twice',
      ),
  })
  .refine((value) => !value.waiveLateFee || value.waiveReason.length >= 3, {
    path: ['waiveReason'],
    message: 'Say why the late fee is waived',
  });
export type CheckInInput = z.infer<typeof checkInSchema>;

export const returnPreviewQuerySchema = z.object({ returnedAt: instant.optional() });
export type ReturnPreviewQuery = z.infer<typeof returnPreviewQuerySchema>;

export const rentalQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['ACTIVE', 'RETURNED']).optional(),
  /** Only rentals still out past their due time. */
  overdue: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  branchId: uuid.optional(),
  customerId: uuid.optional(),
});
export type RentalQuery = z.infer<typeof rentalQuerySchema>;

// --- Request bodies as a caller writes them: fields with defaults may be left out. ---

export type UploadRequestBody = z.input<typeof uploadRequestSchema>;
export type CustomerDocumentBody = z.input<typeof customerDocumentSchema>;
export type ContractTemplateBody = z.input<typeof contractTemplateSchema>;
export type ContractIssueBody = z.input<typeof contractIssueSchema>;
export type ContractAcknowledgeBody = z.input<typeof contractAcknowledgeSchema>;
export type CheckOutBody = z.input<typeof checkOutSchema>;
export type CheckInBody = z.input<typeof checkInSchema>;
export type RentalExtendBody = z.input<typeof rentalExtendSchema>;
export type RentalChargeBody = z.input<typeof rentalChargeSchema>;
export type ChargeWaiveBody = z.input<typeof chargeWaiveSchema>;
