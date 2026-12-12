import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';
import { moneySchema } from './saas.js';

const uuid = z.uuid();
const text = (max: number) => z.string().trim().max(max).default('');
const optionalCode = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .default(null)
    .transform((value) => (value === '' ? null : value));

const inventoryModel = z.enum(['SERIALIZED', 'QUANTITY', 'RESOURCE']);
/** Attribute values as sent by a client; checked against the category's definitions by the API. */
const attributeValues = z
  .record(
    z.string().max(40),
    z.union([z.string().max(2000), z.number(), z.boolean(), z.array(z.string().max(200)).max(100)]),
  )
  .default({});

// ---------------------------------------------------------------------------
// Categories and attributes
// ---------------------------------------------------------------------------

export const categorySchema = z.object({
  name: z.string().trim().min(2, 'Enter a name').max(80),
  description: text(500),
  parentId: uuid.nullable().default(null),
  inventoryModel,
  inspectionRequired: z.boolean().default(false),
  requiredDocuments: z
    .array(z.string().trim().min(1).max(80))
    .max(20)
    .default([])
    .refine((list) => new Set(list.map((item) => item.toLowerCase())).size === list.length, {
      message: 'Each document can be listed once',
    }),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
});
export type CategoryInput = z.infer<typeof categorySchema>;

export const catalogStatusSchema = z.object({ status: z.enum(['ACTIVE', 'ARCHIVED']) });
export type CatalogStatusInput = z.infer<typeof catalogStatusSchema>;

export const categoryFromTemplateSchema = z.object({
  templateKey: z.string().trim().min(1).max(60),
});
export type CategoryFromTemplateInput = z.infer<typeof categoryFromTemplateSchema>;

/** Turns a label into an attribute key: "Plate number" → "plate_number". */
export function attributeKeyFromLabel(label: string): string {
  const key = label
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
    .replace(/_+$/g, '');
  return /^[a-z]/.test(key) ? key : `attr_${key}`.slice(0, 40).replace(/_+$/g, '');
}

const attributeBase = z.object({
  label: z.string().trim().min(1, 'Enter a label').max(60),
  dataType: z.enum(['TEXT', 'NUMBER', 'BOOLEAN', 'DATE', 'SELECT', 'MULTI_SELECT']),
  scope: z.enum(['PRODUCT', 'ASSET', 'BOOKING']),
  isRequired: z.boolean().default(false),
  options: z
    .array(z.string().trim().min(1).max(80))
    .max(100)
    .default([])
    .refine((list) => new Set(list).size === list.length, { message: 'Each option must differ' })
    .refine((list) => list.every((option) => !option.includes(';')), {
      message: 'Options cannot contain a semicolon',
    }),
  validation: z
    .object({
      min: z.number().finite().optional(),
      max: z.number().finite().optional(),
      maxLength: z.number().int().min(1).max(2000).optional(),
    })
    .default({}),
  unit: text(20),
  helpText: text(200),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
});

type AttributeBase = z.infer<typeof attributeBase>;

function attributeRules(value: AttributeBase, context: z.RefinementCtx): void {
  const choice = value.dataType === 'SELECT' || value.dataType === 'MULTI_SELECT';
  if (choice && value.options.length === 0) {
    context.addIssue({ code: 'custom', path: ['options'], message: 'Add at least one option' });
  }
  if (!choice && value.options.length > 0) {
    context.addIssue({
      code: 'custom',
      path: ['options'],
      message: 'Only choice attributes have options',
    });
  }
  const { min, max } = value.validation;
  if (min !== undefined && max !== undefined && min > max) {
    context.addIssue({
      code: 'custom',
      path: ['validation', 'max'],
      message: 'Must not be below the minimum',
    });
  }
}

export const createAttributeSchema = attributeBase
  .extend({
    /** Omit to derive it from the label. It cannot change afterwards. */
    key: z
      .string()
      .trim()
      .regex(/^[a-z][a-z0-9_]{0,39}$/, 'Use lower-case letters, numbers, and underscores')
      .optional(),
  })
  .superRefine(attributeRules);
export type CreateAttributeInput = z.infer<typeof createAttributeSchema>;

/** The key, data type, and scope of an attribute are fixed: stored values depend on them. */
export const updateAttributeSchema = attributeBase
  .omit({ dataType: true, scope: true })
  .extend({ dataType: attributeBase.shape.dataType, scope: attributeBase.shape.scope })
  .superRefine(attributeRules);
export type UpdateAttributeInput = z.infer<typeof updateAttributeSchema>;

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------

export const productSchema = z.object({
  categoryId: uuid,
  name: z.string().trim().min(2, 'Enter a name').max(120),
  sku: optionalCode(60),
  description: text(5000),
  inventoryModel,
  replacementValue: moneySchema.nullable().default(null),
  attributes: attributeValues,
});
export type ProductInput = z.infer<typeof productSchema>;

export const productStatusSchema = z.object({ status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']) });
export type ProductStatusInput = z.infer<typeof productStatusSchema>;

export const productQuerySchema = paginationQuerySchema.extend({
  categoryId: uuid.optional(),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']).optional(),
  inventoryModel: inventoryModel.optional(),
});
export type ProductQuery = z.infer<typeof productQuerySchema>;
export const PRODUCT_SORT_FIELDS = ['name', 'sku', 'status', 'updatedAt'] as const;

export const variantSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(80),
  sku: optionalCode(60),
  barcode: optionalCode(80),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
});
export type VariantInput = z.infer<typeof variantSchema>;

/** Replaces every link of the product. */
export const productLinksSchema = z.object({
  links: z
    .array(
      z.object({
        type: z.enum(['BUNDLE_COMPONENT', 'ACCESSORY', 'ADD_ON']),
        linkedProductId: uuid,
        quantity: z.number().int().min(1).max(1000).default(1),
        isRequired: z.boolean().default(false),
      }),
    )
    .max(100)
    .refine(
      (links) =>
        new Set(links.map((link) => `${link.type}:${link.linkedProductId}`)).size === links.length,
      { message: 'A product can be linked once per type' },
    ),
});
export type ProductLinksInput = z.infer<typeof productLinksSchema>;

// ---------------------------------------------------------------------------
// Serialized assets
// ---------------------------------------------------------------------------

const condition = z.enum(['NEW', 'EXCELLENT', 'GOOD', 'FAIR', 'POOR', 'DAMAGED']);
const reason = z.string().trim().min(3, 'Give a reason').max(300);
const optionalReason = text(300);

const assetFields = {
  assetTag: z
    .string()
    .trim()
    .min(1, 'Enter a tag')
    .max(60)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/, 'Use letters, numbers, and . _ / - only'),
  serialNumber: optionalCode(80),
  barcode: optionalCode(80),
  variantId: uuid.nullable().default(null),
  purchaseDate: z.iso.date().nullable().default(null),
  purchaseCost: moneySchema.nullable().default(null),
  replacementValue: moneySchema.nullable().default(null),
  notes: text(2000),
  attributes: attributeValues,
};

export const createAssetSchema = z.object({
  productId: uuid,
  branchId: uuid,
  condition: condition.default('GOOD'),
  ...assetFields,
});
export type CreateAssetInput = z.infer<typeof createAssetSchema>;

/** Branch, condition, and status change through their own actions, so each leaves a record. */
export const updateAssetSchema = z.object(assetFields);
export type UpdateAssetInput = z.infer<typeof updateAssetSchema>;

export const assetQuerySchema = paginationQuerySchema.extend({
  productId: uuid.optional(),
  branchId: uuid.optional(),
  status: z.enum(['AVAILABLE', 'MAINTENANCE', 'DAMAGED', 'LOST', 'RETIRED']).optional(),
  condition: condition.optional(),
});
export type AssetQuery = z.infer<typeof assetQuerySchema>;
export const ASSET_SORT_FIELDS = [
  'assetTag',
  'operationalStatus',
  'condition',
  'updatedAt',
] as const;

/** Retiring has its own action because it is final. */
export const assetStatusSchema = z.object({
  status: z.enum(['AVAILABLE', 'MAINTENANCE', 'DAMAGED', 'LOST']),
  reason: optionalReason,
});
export type AssetStatusInput = z.infer<typeof assetStatusSchema>;

export const assetConditionSchema = z.object({ condition, notes: text(1000) });
export type AssetConditionInput = z.infer<typeof assetConditionSchema>;

export const assetTransferSchema = z.object({ branchId: uuid, reason: optionalReason });
export type AssetTransferInput = z.infer<typeof assetTransferSchema>;

export const assetRetireSchema = z.object({ reason });
export type AssetRetireInput = z.infer<typeof assetRetireSchema>;

// ---------------------------------------------------------------------------
// Quantity stock
// ---------------------------------------------------------------------------

const stockKey = { productId: uuid, variantId: uuid.nullable().default(null), branchId: uuid };
const quantity = z.number().int().min(1, 'Enter at least 1').max(1_000_000);

export const stockReceiveSchema = z.object({ ...stockKey, quantity, reason: optionalReason });
export type StockReceiveInput = z.infer<typeof stockReceiveSchema>;

/** Sets the counted total. The difference is recorded as an adjustment. */
export const stockAdjustSchema = z.object({
  ...stockKey,
  countedTotal: z.number().int().min(0).max(10_000_000),
  reason,
});
export type StockAdjustInput = z.infer<typeof stockAdjustSchema>;

export const stockWriteOffSchema = z.object({
  ...stockKey,
  quantity,
  /** Take the units from those already held back from renting (the broken ones). */
  fromUnavailable: z.boolean().default(false),
  reason,
});
export type StockWriteOffInput = z.infer<typeof stockWriteOffSchema>;

export const stockTransferSchema = z
  .object({
    productId: uuid,
    variantId: uuid.nullable().default(null),
    fromBranchId: uuid,
    toBranchId: uuid,
    quantity,
    reason: optionalReason,
  })
  .refine((value) => value.fromBranchId !== value.toBranchId, {
    path: ['toBranchId'],
    message: 'Choose a different branch',
  });
export type StockTransferInput = z.infer<typeof stockTransferSchema>;

/** Holds units back from renting, or (with `available: true`) returns them. */
export const stockAvailabilitySchema = z.object({
  ...stockKey,
  quantity,
  available: z.boolean(),
  reason: optionalReason,
});
export type StockAvailabilityInput = z.infer<typeof stockAvailabilitySchema>;

export const balanceQuerySchema = paginationQuerySchema
  .pick({ page: true, pageSize: true, q: true })
  .extend({
    productId: uuid.optional(),
    branchId: uuid.optional(),
  });
export type BalanceQuery = z.infer<typeof balanceQuerySchema>;

/** How far back the inventory dashboard's month-by-month chart reaches. */
export const INVENTORY_DASHBOARD_MONTHS = [3, 6, 12] as const;
export const inventoryDashboardQuerySchema = z.object({
  months: z.coerce
    .number()
    .int()
    .refine((value) => (INVENTORY_DASHBOARD_MONTHS as readonly number[]).includes(value), {
      message: 'Choose 3, 6 or 12 months',
    })
    .default(12),
});
export type InventoryDashboardQuery = z.infer<typeof inventoryDashboardQuerySchema>;

export const movementQuerySchema = paginationQuerySchema
  .pick({ page: true, pageSize: true })
  .extend({
    productId: uuid.optional(),
    assetId: uuid.optional(),
    branchId: uuid.optional(),
    type: z
      .enum([
        'RECEIPT',
        'ADJUSTMENT',
        'WRITE_OFF',
        'TRANSFER_OUT',
        'TRANSFER_IN',
        'MARK_UNAVAILABLE',
        'MARK_AVAILABLE',
        'ASSET_REGISTERED',
        'ASSET_STATUS_CHANGED',
        'ASSET_RETIRED',
      ])
      .optional(),
  });
export type MovementQuery = z.infer<typeof movementQuerySchema>;

// ---------------------------------------------------------------------------
// Bookable resources
// ---------------------------------------------------------------------------

const resourceFields = {
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9-]{0,29}$/, 'Use up to 30 letters, numbers, or hyphens'),
  name: z.string().trim().min(1, 'Enter a name').max(80),
  capacity: z.number().int().min(1).max(100_000).default(1),
  notes: text(2000),
  attributes: attributeValues,
};

export const createResourceSchema = z.object({
  productId: uuid,
  branchId: uuid,
  ...resourceFields,
});
export type CreateResourceInput = z.infer<typeof createResourceSchema>;

export const updateResourceSchema = z.object({ branchId: uuid, ...resourceFields });
export type UpdateResourceInput = z.infer<typeof updateResourceSchema>;

export const resourceStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'MAINTENANCE', 'INACTIVE']),
});
export type ResourceStatusInput = z.infer<typeof resourceStatusSchema>;

export const resourceQuerySchema = paginationQuerySchema
  .pick({ page: true, pageSize: true, q: true })
  .extend({
    productId: uuid.optional(),
    branchId: uuid.optional(),
    status: z.enum(['ACTIVE', 'MAINTENANCE', 'INACTIVE']).optional(),
  });
export type ResourceQuery = z.infer<typeof resourceQuerySchema>;

const clock = z
  .string()
  .regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/, 'Use 24-hour time such as 09:00');

/** "09:30" → 570. "24:00" → 1440. */
export const clockToMinutes = (value: string): number =>
  Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));

export const minutesToClock = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Replaces the whole weekly schedule. An empty list means "follow business hours". */
export const resourceScheduleSchema = z.object({
  windows: z
    .array(
      z
        .object({
          dayOfWeek: z.number().int().min(0).max(6),
          opens: clock,
          closes: clock,
          slotMinutes: z.number().int().min(5).max(1440),
        })
        .superRefine((window, context) => {
          const length = clockToMinutes(window.closes) - clockToMinutes(window.opens);
          if (length <= 0) {
            context.addIssue({
              code: 'custom',
              path: ['closes'],
              message: 'Must be after opening',
            });
          } else if (length % window.slotMinutes !== 0) {
            context.addIssue({
              code: 'custom',
              path: ['slotMinutes'],
              message: 'The window must divide into whole slots',
            });
          }
        }),
    )
    .max(70)
    .superRefine((windows, context) => {
      // Windows on the same day must not overlap.
      windows.forEach((window, index) => {
        const clash = windows.some(
          (other, otherIndex) =>
            otherIndex < index &&
            other.dayOfWeek === window.dayOfWeek &&
            clockToMinutes(other.opens) < clockToMinutes(window.closes) &&
            clockToMinutes(window.opens) < clockToMinutes(other.closes),
        );
        if (clash) {
          context.addIssue({
            code: 'custom',
            path: [index, 'opens'],
            message: 'Overlaps another window on the same day',
          });
        }
      });
    }),
});
export type ResourceScheduleInput = z.infer<typeof resourceScheduleSchema>;

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

export const MAX_IMPORT_ROWS = 1000;

export const csvImportSchema = z.object({
  /** The CSV file's text. The first row is the header. */
  csv: z.string().min(1, 'The file is empty').max(900_000, 'The file is too large'),
});
export type CsvImportInput = z.infer<typeof csvImportSchema>;
