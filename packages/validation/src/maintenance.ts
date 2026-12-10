import { MAINTENANCE_PHOTO_MIME_TYPES } from '@rentflow/types';
import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';

const uuid = z.uuid();
const text = (max: number) => z.string().trim().max(max).default('');
const instant = z.iso.datetime({ offset: true });
const title = z.string().trim().min(1, 'Say what it is about').max(120);
const isRealDate = (value: string) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine(isRealDate, 'Enter a real date');
const money = z
  .string()
  .trim()
  .regex(/^\d{1,10}(\.\d{1,2})?$/, 'Enter an amount such as 1500 or 1500.50')
  .refine((value) => Number(value) > 0, 'The amount must be more than zero');

const priority = z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']);
const workOrderType = z.enum(['REPAIR', 'PREVENTIVE', 'INSPECTION', 'CLEANING']);
const condition = z.enum(['NEW', 'EXCELLENT', 'GOOD', 'FAIR', 'POOR', 'DAMAGED']);

/** Maintenance is always about one asset or one resource. */
const unitShape = { assetId: uuid.optional(), resourceId: uuid.optional() };
const oneUnit = (
  value: { assetId?: string | undefined; resourceId?: string | undefined },
  context: z.RefinementCtx,
) => {
  if (Boolean(value.assetId) === Boolean(value.resourceId)) {
    context.addIssue({
      code: 'custom',
      path: ['assetId'],
      message: 'Choose one asset or one resource',
    });
  }
};

// --- Requests ----------------------------------------------------------------------

export const maintenanceRequestSchema = z
  .object({
    ...unitShape,
    /** Raise it from damage found at a return; the unit is then taken from the report. */
    damageReportId: uuid.optional(),
    title,
    description: text(2000),
    priority: priority.default('NORMAL'),
  })
  .superRefine((value, context) => {
    if (value.damageReportId) {
      if (value.assetId || value.resourceId) {
        context.addIssue({
          code: 'custom',
          path: ['damageReportId'],
          message: 'The unit comes from the damage report; do not name another',
        });
      }
      return;
    }
    oneUnit(value, context);
  });
export type MaintenanceRequestInput = z.infer<typeof maintenanceRequestSchema>;

export const maintenanceRequestCloseSchema = z.object({
  outcome: z.enum(['RESOLVED', 'REJECTED']),
  resolution: z.string().trim().min(1, 'Say what was decided').max(1000),
});
export type MaintenanceRequestCloseInput = z.infer<typeof maintenanceRequestCloseSchema>;

export const maintenanceRequestQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'REJECTED']).optional(),
  branchId: uuid.optional(),
  assetId: uuid.optional(),
  resourceId: uuid.optional(),
});
export type MaintenanceRequestQuery = z.infer<typeof maintenanceRequestQuerySchema>;

// --- Work orders -------------------------------------------------------------------

const windowCheck = (
  value: { plannedStart?: string | undefined; plannedEnd?: string | undefined },
  context: z.RefinementCtx,
) => {
  if (!value.plannedStart || !value.plannedEnd) return;
  const start = new Date(value.plannedStart).getTime();
  const end = new Date(value.plannedEnd).getTime();
  if (end <= start) {
    context.addIssue({
      code: 'custom',
      path: ['plannedEnd'],
      message: 'The end must be after the start',
    });
  } else if (end - start > 90 * 24 * 60 * 60 * 1000) {
    context.addIssue({
      code: 'custom',
      path: ['plannedEnd'],
      message: 'Plan at most 90 days of work in one work order',
    });
  }
};

export const workOrderSchema = z
  .object({
    ...unitShape,
    /** The request this work answers. The unit is then taken from the request. */
    requestId: uuid.optional(),
    type: workOrderType.default('REPAIR'),
    priority: priority.default('NORMAL'),
    title,
    instructions: text(4000),
    /** False for work that does not stop the unit being rented out. */
    outOfService: z.boolean().default(true),
    assignedToId: uuid.nullable().default(null),
    plannedStart: instant,
    plannedEnd: instant,
  })
  .superRefine((value, context) => {
    windowCheck(value, context);
    if (value.requestId) {
      if (value.assetId || value.resourceId) {
        context.addIssue({
          code: 'custom',
          path: ['requestId'],
          message: 'The unit comes from the request; do not name another',
        });
      }
      return;
    }
    oneUnit(value, context);
  });
export type WorkOrderInput = z.infer<typeof workOrderSchema>;

/** What can change while the work has not started. */
export const workOrderUpdateSchema = z
  .object({
    type: workOrderType.optional(),
    priority: priority.optional(),
    title: title.optional(),
    instructions: z.string().trim().max(4000).optional(),
    assignedToId: uuid.nullable().optional(),
    plannedStart: instant.optional(),
    plannedEnd: instant.optional(),
  })
  .superRefine((value, context) => {
    if (Boolean(value.plannedStart) !== Boolean(value.plannedEnd)) {
      context.addIssue({
        code: 'custom',
        path: ['plannedEnd'],
        message: 'Give both the start and the end',
      });
    }
    windowCheck(value, context);
  });
export type WorkOrderUpdateInput = z.infer<typeof workOrderUpdateSchema>;

export const workOrderCompleteSchema = z.object({
  outcome: z.enum(['RETURNED_TO_SERVICE', 'STILL_OUT_OF_SERVICE', 'RETIRED']),
  workDone: z.string().trim().min(1, 'Say what was done').max(4000),
  /** The asset's condition after the work. Not used for resources. */
  conditionAfter: condition.optional(),
});
export type WorkOrderCompleteInput = z.infer<typeof workOrderCompleteSchema>;

export const workOrderCancelSchema = z.object({
  reason: z.string().trim().min(1, 'Say why').max(500),
});
export type WorkOrderCancelInput = z.infer<typeof workOrderCancelSchema>;

export const workOrderQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
  /** Scheduled and in progress together. */
  open: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  type: workOrderType.optional(),
  branchId: uuid.optional(),
  assetId: uuid.optional(),
  resourceId: uuid.optional(),
  /** Only work assigned to the person asking. */
  mine: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});
export type WorkOrderQuery = z.infer<typeof workOrderQuerySchema>;

export const maintenanceCostSchema = z.object({
  type: z.enum(['LABOR', 'PARTS', 'EXTERNAL', 'OTHER']),
  description: z.string().trim().min(1, 'Say what it was for').max(200),
  amount: money,
});
export type MaintenanceCostInput = z.infer<typeof maintenanceCostSchema>;

export const maintenancePhotoSchema = z.object({
  stage: z.enum(['BEFORE', 'AFTER']),
  fileName: z
    .string()
    .trim()
    .min(1, 'Give the file a name')
    .max(200)
    .refine(
      (name) => ![...name].some((char) => char === '/' || char === '\\' || char < ' '),
      'The name cannot contain slashes or line breaks',
    ),
  mimeType: z.enum(MAINTENANCE_PHOTO_MIME_TYPES, 'Upload a JPEG, PNG, or WebP picture'),
  sizeBytes: z
    .number()
    .int()
    .min(1, 'The file is empty')
    .max(100 * 1024 * 1024),
});
export type MaintenancePhotoInput = z.infer<typeof maintenancePhotoSchema>;

// --- Preventive schedules ----------------------------------------------------------

const scheduleFields = {
  title,
  instructions: text(4000),
  type: workOrderType.default('PREVENTIVE'),
  intervalDays: z.number().int().min(1, 'At least every day').max(3650),
  durationMinutes: z
    .number()
    .int()
    .min(15, 'At least 15 minutes')
    .max(30 * 24 * 60)
    .default(120),
  outOfService: z.boolean().default(true),
  leadDays: z.number().int().min(0).max(90).default(7),
  nextDueOn: localDate,
  active: z.boolean().default(true),
};

export const maintenanceScheduleSchema = z
  .object({ ...unitShape, ...scheduleFields })
  .superRefine(oneUnit);
export type MaintenanceScheduleInput = z.infer<typeof maintenanceScheduleSchema>;

export const maintenanceScheduleUpdateSchema = z.object({
  title: title.optional(),
  instructions: z.string().trim().max(4000).optional(),
  type: workOrderType.optional(),
  intervalDays: scheduleFields.intervalDays.optional(),
  durationMinutes: z
    .number()
    .int()
    .min(15)
    .max(30 * 24 * 60)
    .optional(),
  outOfService: z.boolean().optional(),
  leadDays: z.number().int().min(0).max(90).optional(),
  nextDueOn: localDate.optional(),
  active: z.boolean().optional(),
});
export type MaintenanceScheduleUpdateInput = z.infer<typeof maintenanceScheduleUpdateSchema>;

export const maintenanceScheduleQuerySchema = z.object({
  assetId: uuid.optional(),
  resourceId: uuid.optional(),
  active: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});
export type MaintenanceScheduleQuery = z.infer<typeof maintenanceScheduleQuerySchema>;

export const unitHistoryQuerySchema = z.object(unitShape).superRefine(oneUnit);
export type UnitHistoryQuery = z.infer<typeof unitHistoryQuerySchema>;

/** What a caller sends: fields with a default may be left out. */
export type MaintenanceRequestBody = z.input<typeof maintenanceRequestSchema>;
export type WorkOrderBody = z.input<typeof workOrderSchema>;
export type MaintenanceScheduleBody = z.input<typeof maintenanceScheduleSchema>;
