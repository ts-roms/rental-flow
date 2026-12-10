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
/** An amount of money above zero with at most two decimal places, as text. */
const amount = z
  .string()
  .trim()
  .regex(/^\d{1,9}(\.\d{1,2})?$/, 'Enter an amount such as 1500 or 1500.50')
  .refine((value) => Number(value) > 0, 'Enter an amount above 0');

const method = z.enum(['CASH', 'BANK_TRANSFER', 'E_WALLET', 'CARD_TERMINAL', 'ONLINE']);
const target = z.enum(['BOOKING', 'DEPOSIT', 'CHARGE']);

/** A target and, for an extra charge, which one. */
const targetFields = { targetType: target, chargeId: uuid.optional() };
const chargeMatchesTarget = (
  value: { targetType: string; chargeId?: string | undefined },
  context: z.RefinementCtx,
) => {
  if ((value.targetType === 'CHARGE') !== (value.chargeId !== undefined)) {
    context.addIssue({
      code: 'custom',
      path: ['chargeId'],
      message:
        value.targetType === 'CHARGE'
          ? 'Choose the charge'
          : 'A charge is named only when paying an extra charge',
    });
  }
};

/** In cents, so sums are exact. */
const cents = (value: string): number => {
  const [whole = '0', fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
};

export const paymentCreateSchema = z
  .object({
    bookingId: uuid,
    method,
    amount,
    /** A transfer reference, a terminal slip number. */
    reference: text(80),
    note: text(300),
    /** When the money was received. Leave out for now. Never in the future. */
    receivedAt: instant.optional(),
    /**
     * For a bank transfer or e-wallet payment: record it as already checked
     * against the statement. Needs `payments.verify`.
     */
    verified: z.boolean().default(false),
    /**
     * What the money is for. Leave out to pay the rental charges first, then
     * the deposit, then extra charges, oldest first.
     */
    allocations: z
      .array(z.object({ ...targetFields, amount }).superRefine(chargeMatchesTarget))
      .min(1)
      .max(30)
      .optional(),
  })
  .superRefine((value, context) => {
    if (!value.allocations) return;
    const seen = new Set<string>();
    for (const [index, part] of value.allocations.entries()) {
      const key = `${part.targetType}:${part.chargeId ?? ''}`;
      if (seen.has(key)) {
        context.addIssue({
          code: 'custom',
          path: ['allocations', index, 'targetType'],
          message: 'This is listed twice',
        });
      }
      seen.add(key);
    }
    const total = value.allocations.reduce((sum, part) => sum + cents(part.amount), 0);
    if (total !== cents(value.amount)) {
      context.addIssue({
        code: 'custom',
        path: ['allocations'],
        message: 'The parts must add up to the amount',
      });
    }
  });
export type PaymentCreateInput = z.infer<typeof paymentCreateSchema>;
export type PaymentCreateBody = z.input<typeof paymentCreateSchema>;

export const paymentVerifySchema = z.object({
  /** The reference seen on the statement, if it differs from what was recorded. */
  reference: z.string().trim().max(80).optional(),
});
export type PaymentVerifyInput = z.infer<typeof paymentVerifySchema>;
export type PaymentVerifyBody = z.input<typeof paymentVerifySchema>;

export const paymentRejectSchema = z.object({
  reason: z.string().trim().min(3, 'Say why the payment is rejected').max(300),
});
export type PaymentRejectInput = z.infer<typeof paymentRejectSchema>;

export const refundCreateSchema = z
  .object({
    bookingId: uuid,
    ...targetFields,
    /** The payment being paid back. Required except for a deposit paid back by hand. */
    paymentId: uuid.optional(),
    amount,
    /** How the money goes back. Leave out to use the payment's own method. */
    method: method.optional(),
    reason: z.string().trim().min(3, 'Give a reason').max(300),
    reference: text(80),
  })
  .superRefine((value, context) => {
    chargeMatchesTarget(value, context);
    if (value.targetType !== 'DEPOSIT' && !value.paymentId) {
      context.addIssue({
        code: 'custom',
        path: ['paymentId'],
        message: 'Choose the payment to refund',
      });
    }
    if (!value.paymentId && !value.method) {
      context.addIssue({
        code: 'custom',
        path: ['method'],
        message: 'Say how the money is paid back',
      });
    }
  });
export type RefundCreateInput = z.infer<typeof refundCreateSchema>;
export type RefundCreateBody = z.input<typeof refundCreateSchema>;

export const depositDeductSchema = z.object({
  amount,
  /** The extra charge the deposit pays. Leave out to pay the rental charges. */
  chargeId: uuid.optional(),
  reason: z.string().trim().min(3, 'Give a reason').max(300),
});
export type DepositDeductInput = z.infer<typeof depositDeductSchema>;
export type DepositDeductBody = z.input<typeof depositDeductSchema>;

export const paymentQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['PENDING', 'SUCCEEDED', 'FAILED']).optional(),
  method: method.optional(),
  bookingId: uuid.optional(),
  branchId: uuid.optional(),
  /** Days in the business's timezone, both included. */
  from: localDate.optional(),
  to: localDate.optional(),
});
export type PaymentQuery = z.infer<typeof paymentQuerySchema>;

export const refundQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['PENDING', 'SUCCEEDED', 'FAILED']).optional(),
  bookingId: uuid.optional(),
  branchId: uuid.optional(),
});
export type RefundQuery = z.infer<typeof refundQuerySchema>;

const MAX_RANGE_DAYS = 366;
const range = {
  from: localDate,
  to: localDate,
};
const rangeInOrder = (value: { from: string; to: string }, context: z.RefinementCtx) => {
  const days = (Date.parse(value.to) - Date.parse(value.from)) / 86_400_000;
  if (days < 0) {
    context.addIssue({ code: 'custom', path: ['to'], message: 'The end is before the start' });
  } else if (days > MAX_RANGE_DAYS) {
    context.addIssue({
      code: 'custom',
      path: ['to'],
      message: 'Choose a period of at most a year',
    });
  }
};

export const financeSummaryQuerySchema = z
  .object({ ...range, branchId: uuid.optional() })
  .superRefine(rangeInOrder);
export type FinanceSummaryQuery = z.infer<typeof financeSummaryQuerySchema>;

export const ledgerQuerySchema = paginationQuerySchema.extend({
  from: localDate.optional(),
  to: localDate.optional(),
  /** Only entries that touch this account. */
  accountCode: z
    .string()
    .regex(/^\d{4}$/)
    .optional(),
  bookingId: uuid.optional(),
});
export type LedgerQuery = z.infer<typeof ledgerQuerySchema>;

export const outstandingQuerySchema = paginationQuerySchema.extend({
  branchId: uuid.optional(),
});
export type OutstandingQuery = z.infer<typeof outstandingQuerySchema>;

/** The header every money-moving request carries. */
export const idempotencyKeySchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{16,80}$/, 'Use 16 to 80 letters, digits, hyphens or underscores');
