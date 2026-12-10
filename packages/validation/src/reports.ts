import { REPORT_EXPORT_KEYS, type DashboardStats } from '@rentflow/types';
import { z } from 'zod';

const isRealDate = (value: string) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine(isRealDate, 'Enter a real date');

/** The longest period a report covers, like the finance summary. */
export const REPORT_MAX_RANGE_DAYS = 366;
const MAX_RANGE_DAYS = REPORT_MAX_RANGE_DAYS;

function checkRange(
  from: string | undefined,
  to: string | undefined,
  path: string,
  context: z.RefinementCtx,
) {
  if (!from || !to) return;
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (days < 0) {
    context.addIssue({ code: 'custom', path: [path], message: 'The end is before the start' });
  } else if (days > MAX_RANGE_DAYS) {
    context.addIssue({
      code: 'custom',
      path: [path],
      message: 'Choose a period of at most a year',
    });
  }
}

/**
 * The dashboard's period and the one it is compared with, as dates in the
 * business's time zone. Leave the previous period out to compare with the same
 * number of days just before.
 */
export const dashboardStatsQuerySchema = z
  .object({
    from: localDate,
    to: localDate,
    prevFrom: localDate.optional(),
    prevTo: localDate.optional(),
  })
  .superRefine((value, context) => {
    checkRange(value.from, value.to, 'to', context);
    if (Boolean(value.prevFrom) !== Boolean(value.prevTo)) {
      const missing = value.prevFrom ? 'prevTo' : 'prevFrom';
      context.addIssue({
        code: 'custom',
        path: [missing],
        message: 'Give both ends of the previous period, or neither',
      });
    }
    checkRange(value.prevFrom, value.prevTo, 'prevTo', context);
  });
export type DashboardStatsQuery = z.infer<typeof dashboardStatsQuerySchema>;
export type DashboardStatsQueryInput = z.input<typeof dashboardStatsQuerySchema>;

// --- Response, for the API documentation -------------------------------------------

const count = z.number().int().nonnegative();
const money = z.string().describe('An amount with two decimal places, such as "1500.00"');
const range = z.object({ from: z.string(), to: z.string() });
const bookingStatus = z.enum([
  'DRAFT',
  'PENDING',
  'CONFIRMED',
  'CHECKED_OUT',
  'COMPLETED',
  'CANCELLED',
  'REJECTED',
  'EXPIRED',
  'NO_SHOW',
]);
const assetStatus = z.enum(['AVAILABLE', 'MAINTENANCE', 'DAMAGED', 'LOST', 'RETIRED']);
const paymentMethod = z.enum(['CASH', 'BANK_TRANSFER', 'E_WALLET', 'CARD_TERMINAL', 'ONLINE']);

const bookingCounts = z.object({
  total: count,
  byStatus: z.record(bookingStatus, count),
});

/** The figures of `GET /finance/summary`. */
const financeSummary = z.object({
  from: z.string(),
  to: z.string(),
  timezone: z.string(),
  currency: z.string(),
  collections: z.object({
    total: money,
    byMethod: z.array(z.object({ method: paymentMethod, amount: money, count })),
    byDay: z.array(z.object({ date: z.string(), amount: money })),
  }),
  refunds: z.object({ total: money, count }),
  revenue: z.object({
    rental: money,
    lateFees: money,
    damages: money,
    services: money,
    total: money,
  }),
  taxCollected: money,
  deposits: z.object({ collected: money, deducted: money, refunded: money, heldNow: money }),
  outstanding: z.object({ total: money, bookings: count }),
});

/** The figures of `GET /maintenance/overview`. */
const maintenanceOverview = z.object({
  openRequests: count,
  scheduled: count,
  inProgress: count,
  overdue: count,
  unitsOutOfService: count,
  costThisMonth: money,
  currency: z.string(),
});

export const dashboardStatsSchema = z.object({
  period: range,
  previousPeriod: range,
  timezone: z.string(),
  bookings: z
    .object({ current: bookingCounts, previous: bookingCounts, pending: count })
    .optional()
    .describe('Needs bookings.read'),
  customerRequests: z.object({ open: count }).optional().describe('Needs bookings.read'),
  rentals: z.object({ active: count, overdue: count }).optional().describe('Needs rentals.read'),
  assets: z
    .object({ byStatus: z.record(assetStatus, count) })
    .optional()
    .describe('Needs inventory.read'),
  maintenance: maintenanceOverview.optional().describe('Needs maintenance.read'),
  finance: z
    .object({ current: financeSummary, previous: financeSummary })
    .optional()
    .describe('Needs finance.read'),
}) satisfies z.ZodType<DashboardStats>;

// --- Report filters --------------------------------------------------------------------

const filters = {
  /** Calendar dates in the business timezone, both included. */
  from: localDate,
  to: localDate,
  branchId: z.uuid().optional(),
  categoryId: z.uuid().optional(),
  inventoryModel: z.enum(['SERIALIZED', 'QUANTITY', 'RESOURCE']).optional(),
};

const rangeInOrder = (value: { from: string; to: string }, context: z.RefinementCtx) =>
  checkRange(value.from, value.to, 'to', context);

/** The filters every report takes. */
export const reportQuerySchema = z.object(filters).superRefine(rangeInOrder);
export type ReportQuery = z.infer<typeof reportQuerySchema>;

export const reportExportQuerySchema = z
  .object({ ...filters, report: z.enum(REPORT_EXPORT_KEYS) })
  .superRefine(rangeInOrder);
export type ReportExportQuery = z.infer<typeof reportExportQuerySchema>;
