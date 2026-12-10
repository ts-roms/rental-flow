import { describe, expect, it } from 'vitest';
import {
  blockSchema,
  bookingCreateSchema,
  bookingQuerySchema,
  customerSchema,
  timelineQuerySchema,
} from './bookings.js';

const A = '018f0000-0000-7000-8000-000000000001';
const B = '018f0000-0000-7000-8000-000000000002';
const booking = {
  customerId: A,
  branchId: A,
  startsAt: '2027-03-01T09:00:00+08:00',
  endsAt: '2027-03-01T17:00:00+08:00',
  items: [{ productId: A }],
};
const paths = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.success ? [] : result.error!.issues.map((issue) => issue.path.join('.'));

describe('bookingCreateSchema', () => {
  it('fills in the defaults of a simple booking', () => {
    const parsed = bookingCreateSchema.parse(booking);
    expect(parsed).toMatchObject({
      channel: 'STAFF',
      status: 'PENDING',
      holdMinutes: null,
      discountCode: null,
      overrideRules: false,
      repeat: null,
    });
    expect(parsed.items[0]).toEqual({
      productId: A,
      variantId: null,
      quantity: 1,
      unitIds: [],
      addOns: [],
    });
  });

  it('refuses an end that is not after the start', () => {
    expect(paths(bookingCreateSchema.safeParse({ ...booking, endsAt: booking.startsAt }))).toEqual([
      'endsAt',
    ]);
  });

  it('refuses a time with no offset, which would be ambiguous', () => {
    expect(
      paths(bookingCreateSchema.safeParse({ ...booking, startsAt: '2027-03-01T09:00:00' })),
    ).toContain('startsAt');
  });

  it('needs as many chosen units as the quantity', () => {
    const item = (unitIds: string[], quantity: number) =>
      bookingCreateSchema.safeParse({ ...booking, items: [{ productId: A, quantity, unitIds }] });
    expect(item([A, B], 2).success).toBe(true);
    expect(paths(item([A], 2))).toEqual(['items.0.unitIds']);
    expect(item([A, A], 2).success).toBe(false);
  });

  it('refuses the same product listed twice, and an empty booking', () => {
    expect(
      paths(
        bookingCreateSchema.safeParse({ ...booking, items: [{ productId: A }, { productId: A }] }),
      ),
    ).toEqual(['items']);
    expect(paths(bookingCreateSchema.safeParse({ ...booking, items: [] }))).toEqual(['items']);
  });

  it('does not let a client choose channels or statuses reserved for the system', () => {
    expect(bookingCreateSchema.safeParse({ ...booking, channel: 'ONLINE' }).success).toBe(false);
    expect(bookingCreateSchema.safeParse({ ...booking, status: 'COMPLETED' }).success).toBe(false);
  });

  it('upper-cases the discount code and treats a blank one as none', () => {
    expect(bookingCreateSchema.parse({ ...booking, discountCode: ' save10 ' }).discountCode).toBe(
      'SAVE10',
    );
    expect(bookingCreateSchema.parse({ ...booking, discountCode: '' }).discountCode).toBeNull();
  });

  it('limits a repeating series', () => {
    const repeat = (count: number) =>
      bookingCreateSchema.safeParse({ ...booking, repeat: { every: 'WEEK', count } }).success;
    expect([repeat(1), repeat(2), repeat(52), repeat(53)]).toEqual([false, true, true, false]);
  });
});

describe('customerSchema', () => {
  it('lower-cases the email and treats a blank one as none', () => {
    expect(customerSchema.parse({ firstName: 'Ana', email: 'ANA@Example.Test' }).email).toBe(
      'ana@example.test',
    );
    expect(customerSchema.parse({ firstName: 'Ana', email: '' }).email).toBeNull();
    expect(customerSchema.safeParse({ firstName: 'Ana', email: 'not-an-email' }).success).toBe(
      false,
    );
  });

  it('needs a company name for a company', () => {
    expect(paths(customerSchema.safeParse({ type: 'COMPANY', firstName: 'Ben' }))).toEqual([
      'companyName',
    ]);
  });
});

describe('query and block schemas', () => {
  it('wants both ends of a booking window or neither', () => {
    expect(bookingQuerySchema.safeParse({ from: booking.startsAt }).success).toBe(false);
    expect(
      bookingQuerySchema.safeParse({ from: booking.startsAt, to: booking.endsAt }).success,
    ).toBe(true);
    expect(bookingQuerySchema.safeParse({}).success).toBe(true);
  });

  it('caps a timeline at 93 days', () => {
    const window = (to: string) =>
      timelineQuerySchema.safeParse({ branchId: A, from: '2027-01-01T00:00:00Z', to }).success;
    expect(window('2027-04-04T00:00:00Z')).toBe(true);
    expect(window('2027-04-05T00:00:00Z')).toBe(false);
  });

  it('blocks exactly one asset or resource', () => {
    const block = (target: object) =>
      blockSchema.safeParse({
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
        reason: 'Repair',
        ...target,
      }).success;
    expect(block({ assetId: A })).toBe(true);
    expect(block({ resourceId: A })).toBe(true);
    expect(block({})).toBe(false);
    expect(block({ assetId: A, resourceId: B })).toBe(false);
  });
});
