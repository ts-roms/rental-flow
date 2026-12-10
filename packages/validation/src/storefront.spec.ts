import { describe, expect, it } from 'vitest';
import {
  customerRegisterSchema,
  domainNameSchema,
  hostQuerySchema,
  onlineBookingSchema,
  portalRequestSchema,
  storeImageUploadSchema,
  storeQuoteSchema,
  storeSlugParamSchema,
  storefrontSettingsSchema,
} from './storefront.js';

const id = '018f4e2a-7b1c-7d3e-9a4f-123456789abc';
const other = '018f4e2a-7b1c-7d3e-9a4f-123456789abd';
const booking = {
  branchId: id,
  startsAt: '2027-03-01T09:00:00+08:00',
  endsAt: '2027-03-03T09:00:00+08:00',
  items: [{ productId: id }],
  acceptPolicies: true,
};
const paths = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.success ? [] : (result.error?.issues ?? []).map((issue) => issue.path.join('.'));

describe('online booking input', () => {
  it('fills in what was left out', () => {
    expect(onlineBookingSchema.parse(booking)).toMatchObject({
      discountCode: null,
      customerNote: '',
      items: [{ productId: id, variantId: null, quantity: 1, addOns: [] }],
    });
  });

  it('refuses anything a customer must not decide', () => {
    for (const extra of [
      { status: 'CONFIRMED' },
      { channel: 'STAFF' },
      { holdMinutes: 99_999 },
      { overrideRules: true },
      { customerId: other },
    ]) {
      expect(
        onlineBookingSchema.safeParse({ ...booking, ...extra }).success,
        JSON.stringify(extra),
      ).toBe(false);
    }
    // Choosing particular units is for staff: the field is dropped, not honoured.
    const parsed = onlineBookingSchema.parse({
      ...booking,
      items: [{ productId: id, unitIds: [other] }],
    });
    expect(parsed.items[0]).not.toHaveProperty('unitIds');
  });

  it('needs the policies accepted, a real period, and each product once', () => {
    expect(paths(onlineBookingSchema.safeParse({ ...booking, acceptPolicies: false }))).toEqual([
      'acceptPolicies',
    ]);
    expect(paths(onlineBookingSchema.safeParse({ ...booking, endsAt: booking.startsAt }))).toEqual([
      'endsAt',
    ]);
    expect(
      paths(onlineBookingSchema.safeParse({ ...booking, endsAt: '2029-03-01T09:00:00+08:00' })),
    ).toEqual(['endsAt']);
    expect(
      paths(
        onlineBookingSchema.safeParse({
          ...booking,
          items: [{ productId: id }, { productId: id, quantity: 2 }],
        }),
      ),
    ).toEqual(['items']);
    expect(paths(onlineBookingSchema.safeParse({ ...booking, items: [] }))).toEqual(['items']);
  });
});

describe('public quotes', () => {
  it('never takes a customer group from the request', () => {
    const parsed = storeQuoteSchema.parse({
      productId: id,
      branchId: id,
      startsAt: booking.startsAt,
      endsAt: booking.endsAt,
      customerTag: 'VIP',
      discountCode: ' summer ',
    });
    expect(parsed).not.toHaveProperty('customerTag');
    expect(parsed.discountCode).toBe('SUMMER');
  });
});

describe('customer sign-up', () => {
  const account = {
    firstName: 'Maria',
    lastName: 'Santos',
    email: ' Maria@Example.test ',
    phone: '0917 555 0101',
    password: 'Correct-Horse-42-Battery',
    acceptTerms: true,
  };

  it('normalises the email and requires the terms', () => {
    expect(customerRegisterSchema.parse(account).email).toBe('maria@example.test');
    expect(paths(customerRegisterSchema.safeParse({ ...account, acceptTerms: false }))).toEqual([
      'acceptTerms',
    ]);
  });

  it('applies the password policy and needs a reachable phone number', () => {
    expect(paths(customerRegisterSchema.safeParse({ ...account, password: 'short' }))).toContain(
      'password',
    );
    expect(
      paths(customerRegisterSchema.safeParse({ ...account, password: 'maria-Long-Enough-42!' })),
    ).toContain('password');
    expect(paths(customerRegisterSchema.safeParse({ ...account, phone: '123' }))).toEqual([
      'phone',
    ]);
    expect(paths(customerRegisterSchema.safeParse({ ...account, phone: 'call me' }))).toEqual([
      'phone',
    ]);
  });
});

describe('customer requests', () => {
  const base = { message: 'Please help with this.' };

  it('ties everything but a question to a booking', () => {
    expect(portalRequestSchema.safeParse({ ...base, type: 'SUPPORT' }).success).toBe(true);
    expect(paths(portalRequestSchema.safeParse({ ...base, type: 'CANCELLATION' }))).toEqual([
      'bookingId',
    ]);
  });

  it('needs the new times for a change of dates or an extension', () => {
    expect(
      paths(portalRequestSchema.safeParse({ ...base, type: 'RESCHEDULE', bookingId: id })),
    ).toEqual(['requestedStartsAt']);
    expect(
      paths(portalRequestSchema.safeParse({ ...base, type: 'EXTENSION', bookingId: id })),
    ).toEqual(['requestedEndsAt']);
    expect(
      paths(
        portalRequestSchema.safeParse({
          ...base,
          type: 'RESCHEDULE',
          bookingId: id,
          requestedStartsAt: booking.endsAt,
          requestedEndsAt: booking.startsAt,
        }),
      ),
    ).toEqual(['requestedEndsAt']);
  });
});

describe('site settings, pictures and domains', () => {
  it('keeps the hold time within bounds', () => {
    const settings = {
      enabled: true,
      onlineBookingEnabled: true,
      onlineHoldMinutes: 1440,
    };
    expect(storefrontSettingsSchema.parse(settings)).toMatchObject({ tagline: '', about: '' });
    for (const minutes of [0, 14, 10_081, 1.5]) {
      expect(
        storefrontSettingsSchema.safeParse({ ...settings, onlineHoldMinutes: minutes }).success,
      ).toBe(false);
    }
  });

  it('accepts only small pictures of known types, owned by the right thing', () => {
    const picture = { fileName: 'car.png', mimeType: 'image/png', sizeBytes: 1000 };
    expect(storeImageUploadSchema.safeParse({ ...picture, kind: 'LOGO' }).success).toBe(true);
    expect(
      storeImageUploadSchema.safeParse({ ...picture, kind: 'PRODUCT', productId: id }).success,
    ).toBe(true);
    expect(paths(storeImageUploadSchema.safeParse({ ...picture, kind: 'PRODUCT' }))).toEqual([
      'productId',
    ]);
    expect(
      paths(storeImageUploadSchema.safeParse({ ...picture, kind: 'LOGO', productId: id })),
    ).toEqual(['productId']);
    expect(
      paths(
        storeImageUploadSchema.safeParse({ ...picture, kind: 'LOGO', mimeType: 'image/svg+xml' }),
      ),
    ).toEqual(['mimeType']);
    expect(
      paths(storeImageUploadSchema.safeParse({ ...picture, kind: 'LOGO', sizeBytes: 6_000_000 })),
    ).toEqual(['sizeBytes']);
    expect(
      paths(storeImageUploadSchema.safeParse({ ...picture, kind: 'LOGO', fileName: '../x.png' })),
    ).toEqual(['fileName']);
  });

  it('accepts host names only', () => {
    expect(domainNameSchema.parse(' Rentals.Example.COM ')).toBe('rentals.example.com');
    for (const bad of [
      'https://rentals.example.com',
      'rentals.example.com/path',
      'localhost',
      'exa mple.com',
      '-bad.example.com',
      'example.com:8080',
      '192.168.1.1',
    ]) {
      expect(domainNameSchema.safeParse(bad).success, bad).toBe(false);
    }
    // A Host header may carry a port; the domain is what is looked up.
    expect(hostQuerySchema.parse({ host: 'Rentals.example.com:3000' }).host).toBe(
      'rentals.example.com',
    );
  });

  it('accepts only addresses shaped like a business address', () => {
    expect(storeSlugParamSchema.parse('Acme-Rentals')).toBe('acme-rentals');
    for (const bad of ['a', '../etc', 'acme rentals', 'acme_rentals', '-acme']) {
      expect(storeSlugParamSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
});
