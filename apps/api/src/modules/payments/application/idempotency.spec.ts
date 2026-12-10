import { describe, expect, it } from 'vitest';
import { requestHash } from './idempotency.service.js';

describe('request fingerprints', () => {
  it('ignores key order and left-out fields', () => {
    expect(requestHash('payment.record', { amount: '10', bookingId: 'b', note: undefined })).toBe(
      requestHash('payment.record', { bookingId: 'b', amount: '10' }),
    );
    expect(requestHash('s', { parts: [{ a: 1, b: 2 }] })).toBe(
      requestHash('s', { parts: [{ b: 2, a: 1 }] }),
    );
  });

  it('changes with the content, the order of a list, and the operation', () => {
    const base = requestHash('payment.record', { amount: '10', bookingId: 'b' });
    expect(requestHash('payment.record', { amount: '10.00', bookingId: 'b' })).not.toBe(base);
    expect(requestHash('refund.create', { amount: '10', bookingId: 'b' })).not.toBe(base);
    expect(requestHash('s', { parts: [1, 2] })).not.toBe(requestHash('s', { parts: [2, 1] }));
  });
});
