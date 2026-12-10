import { describe, expect, it } from 'vitest';
import {
  depositDeductSchema,
  financeSummaryQuerySchema,
  idempotencyKeySchema,
  paymentCreateSchema,
  refundCreateSchema,
} from './payments.js';

const ID = '01a2589b-5a14-7598-afdf-e67df8d0a33d';
const OTHER = '01a2589a-f840-7b7c-b00d-e42c091f7246';
const paths = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.success ? [] : [...new Set(result.error!.issues.map((issue) => issue.path.join('.')))];

describe('recording a payment', () => {
  const base = { bookingId: ID, method: 'CASH', amount: '1500.50' };

  it('fills in what was left out', () => {
    expect(paymentCreateSchema.parse(base)).toEqual({
      ...base,
      reference: '',
      note: '',
      verified: false,
    });
  });

  it('takes money as exact text above zero', () => {
    for (const amount of ['0', '0.00', '-1', '1.005', '1e3', '1,500', '', 'abc']) {
      expect(paths(paymentCreateSchema.safeParse({ ...base, amount }))).toEqual(['amount']);
    }
    expect(paymentCreateSchema.safeParse({ ...base, amount: '0.01' }).success).toBe(true);
    expect(paymentCreateSchema.safeParse({ ...base, method: 'CHEQUE' }).success).toBe(false);
  });

  it('requires the parts to add up exactly, with no rounding drift', () => {
    const parts = (allocations: object[]) =>
      paymentCreateSchema.safeParse({ ...base, amount: '0.30', allocations });
    expect(
      parts([
        { targetType: 'BOOKING', amount: '0.10' },
        { targetType: 'DEPOSIT', amount: '0.20' },
      ]).success,
    ).toBe(true);
    expect(paths(parts([{ targetType: 'BOOKING', amount: '0.29' }]))).toEqual(['allocations']);
    expect(
      paths(
        parts([
          { targetType: 'BOOKING', amount: '0.10' },
          { targetType: 'BOOKING', amount: '0.20' },
        ]),
      ),
    ).toEqual(['allocations.1.targetType']);
  });

  it('names a charge only when paying an extra charge', () => {
    const one = (part: object) =>
      paymentCreateSchema.safeParse({ ...base, allocations: [{ amount: '1500.50', ...part }] });
    expect(one({ targetType: 'CHARGE', chargeId: OTHER }).success).toBe(true);
    expect(paths(one({ targetType: 'CHARGE' }))).toEqual(['allocations.0.chargeId']);
    expect(paths(one({ targetType: 'DEPOSIT', chargeId: OTHER }))).toEqual([
      'allocations.0.chargeId',
    ]);
  });
});

describe('refunds and deposit deductions', () => {
  const base = { bookingId: ID, amount: '100', reason: 'Cancelled in time' };

  it('needs a payment to refund, except for a deposit paid back by hand', () => {
    expect(
      refundCreateSchema.safeParse({ ...base, targetType: 'BOOKING', paymentId: OTHER }).success,
    ).toBe(true);
    expect(paths(refundCreateSchema.safeParse({ ...base, targetType: 'BOOKING' }))).toEqual([
      'paymentId',
      'method',
    ]);
    expect(
      refundCreateSchema.safeParse({ ...base, targetType: 'DEPOSIT', method: 'CASH' }).success,
    ).toBe(true);
    expect(paths(refundCreateSchema.safeParse({ ...base, targetType: 'DEPOSIT' }))).toEqual([
      'method',
    ]);
  });

  it('needs a reason', () => {
    expect(
      paths(
        refundCreateSchema.safeParse({
          ...base,
          reason: ' ',
          targetType: 'DEPOSIT',
          method: 'CASH',
        }),
      ),
    ).toEqual(['reason']);
    expect(paths(depositDeductSchema.safeParse({ amount: '50' }))).toEqual(['reason']);
    expect(depositDeductSchema.safeParse({ amount: '50', reason: 'Late fee' }).success).toBe(true);
  });
});

describe('report periods and idempotency keys', () => {
  it('keeps a period in order and within a year', () => {
    expect(
      financeSummaryQuerySchema.safeParse({ from: '2026-12-01', to: '2026-12-31' }).success,
    ).toBe(true);
    expect(
      paths(financeSummaryQuerySchema.safeParse({ from: '2026-12-31', to: '2026-12-01' })),
    ).toEqual(['to']);
    expect(
      paths(financeSummaryQuerySchema.safeParse({ from: '2025-01-01', to: '2026-12-01' })),
    ).toEqual(['to']);
    expect(
      paths(financeSummaryQuerySchema.safeParse({ from: '2026-02-30', to: '2026-03-01' })),
    ).toContain('from');
  });

  it('accepts keys long enough to be unique and nothing exotic', () => {
    expect(idempotencyKeySchema.safeParse('3f1c9a52-7b1e-4a65-9d0e-1c2b3a4d5e6f').success).toBe(
      true,
    );
    for (const key of [
      'short',
      'has spaces in it 1234567',
      'x'.repeat(81),
      'semi;colon-0123456789',
    ]) {
      expect(idempotencyKeySchema.safeParse(key).success).toBe(false);
    }
  });
});
