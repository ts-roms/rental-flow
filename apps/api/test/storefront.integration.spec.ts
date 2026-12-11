import { randomUUID } from 'node:crypto';
import type {
  BookingDetail,
  BookingSummary,
  BranchInfo,
  BusinessProfile,
  CategoryDetail,
  ContractInfo,
  CustomerInfo,
  CustomerRequestInfo,
  DownloadLink,
  PaymentInfo,
  PortalBookingDetail,
  PortalBookingSummary,
  PortalCheckout,
  PortalDashboard,
  PortalProfile,
  PortalRequest,
  PortalSession,
  ProductDetail,
  RentalDetail,
  StoreAvailability,
  StoreCalendar,
  StoreDaySlots,
  StoreImageInfo,
  StoreImageTicket,
  StoreInfo,
  StoreProductCard,
  StoreProductDetail,
  StoreQuote,
  StorefrontSettings,
  TenantDomainInfo,
} from '@rentflow/types';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TXT_RESOLVER } from '../src/modules/storefront/application/storefront-admin.service.js';
import { Browser, PASSWORD, bootTestApp, uniqueEmail, type TestApp } from './harness.js';

let sequence = 0;
const unique = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(sequence += 1)}`;
const at = (date: string, time = '09:00') => `${date}T${time}:00+08:00`;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

interface Reply<T> {
  status: number;
  body: { data: T; error?: { code: string; details?: { path: string; message: string }[] } };
}

/** DNS as the tests see it: only the records put here exist. */
const dnsRecords = new Map<string, string[][]>();
const fakeDns = {
  resolveTxt: async (name: string) => {
    const found = dnsRecords.get(name);
    if (!found) throw new Error('ENOTFOUND');
    return found;
  },
};

describe('Public site and customer portal', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootTestApp((builder) => builder.overrideProvider(TXT_RESOLVER).useValue(fakeDns));
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.resetRateLimits();
  });

  async function ok<T>(response: Promise<Reply<T>> | PromiseLike<Reply<T>>, status = 200) {
    const settled = await response;
    expect(settled.status, JSON.stringify(settled.body)).toBe(status);
    return settled.body.data;
  }
  const created = <T>(browser: Browser, path: string, body: object) =>
    ok<T>(browser.post(path, body), 201);
  const codeOf = (response: Reply<unknown>) => response.body.error?.code;
  const anonymous = () => new Browser(t);

  const siteSettings = {
    enabled: true,
    tagline: 'Cars for every trip',
    about: 'A family business since 1998.',
    onlineBookingEnabled: true,
    onlineHoldMinutes: 1440,
    paymentInstructions: 'Pay by GCash to the number on your booking email.',
  };

  /** A business with one active, priced car product and two cars, with its site switched on. */
  /** Puts a business on a plan directly, as a platform administrator would. */
  async function usePlan(tenantId: string, key: string) {
    const plan = await t.platform.subscriptionPlan.findFirstOrThrow({ where: { key } });
    await t.platform.subscription.update({ where: { tenantId }, data: { planId: plan.id } });
  }

  async function shop(name: string, options: { site?: boolean } = {}) {
    const owner = new Browser(t);
    await owner.register(name);
    const tenantId = owner.context!.tenant!.id;
    const slug = owner.context!.tenant!.slug;
    // The public site is a plan feature that only Enterprise includes.
    await usePlan(tenantId, 'ENTERPRISE');
    const branches: BranchInfo[] = (await owner.get('/branches').expect(200)).body.data;
    const main = branches.find((branch) => branch.isDefault)!;
    const profile: BusinessProfile = (await owner.get('/business').expect(200)).body.data;
    await owner
      .put('/business', { ...profile, taxRate: '0', taxInclusive: false, handoverPayment: 'NONE' })
      .expect(200);
    const category = await created<CategoryDetail>(owner, '/categories', {
      name: unique('Cars'),
      inventoryModel: 'SERIALIZED',
    });
    const car = await created<ProductDetail>(owner, '/products', {
      categoryId: category.id,
      name: unique('Sedan'),
      description: 'A compact sedan that seats five.',
      inventoryModel: 'SERIALIZED',
    });
    await owner.patch(`/products/${car.id}/status`, { status: 'ACTIVE' }).expect(200);
    await owner
      .put(`/products/${car.id}/rates`, {
        rates: [
          { unit: 'HOUR', amount: '100' },
          { unit: 'DAY', amount: '1000' },
        ],
      })
      .expect(200);
    const tags: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const tag = unique('TAG').toUpperCase();
      tags.push(tag);
      await created(owner, '/assets', { productId: car.id, branchId: main.id, assetTag: tag });
    }
    if (options.site !== false) await owner.put('/storefront/settings', siteSettings).expect(200);
    const wants = (date = '2027-03-01', until = '2027-03-03') => ({
      branchId: main.id,
      startsAt: at(date),
      endsAt: at(until),
      items: [{ productId: car.id }],
      acceptPolicies: true,
    });
    return { owner, tenantId, slug, main, category, car, tags, wants };
  }

  /** Someone who signs up on a business's site. Their email is confirmed unless told otherwise. */
  async function shopper(slug: string, options: { verify?: boolean; email?: string } = {}) {
    const browser = new Browser(t);
    const email = options.email ?? uniqueEmail('shopper');
    const response = await browser.post(`/store/${slug}/register`, {
      firstName: 'Maria',
      lastName: 'Santos',
      email,
      phone: '09175550101',
      password: PASSWORD,
      acceptTerms: true,
    });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    if (options.verify !== false) await confirmEmail(email);
    return { browser, email };
  }

  async function confirmEmail(email: string) {
    const token = t.mail.tokenFor(email, '/verify-email')!;
    expect(token).toBeTruthy();
    expect((await anonymous().post('/auth/verify-email', { token })).status).toBe(204);
  }

  const session = (browser: Browser, slug: string) =>
    ok<PortalSession>(browser.get(`/portal/${slug}/session`));
  const book = (browser: Browser, slug: string, body: object) =>
    browser.post(`/portal/${slug}/bookings`, body) as Promise<Reply<PortalBookingDetail>>;
  const mine = (browser: Browser, slug: string, id: string) =>
    ok<PortalBookingDetail>(browser.get(`/portal/${slug}/bookings/${id}`));

  // -------------------------------------------------------------------------
  describe('finding a business by its address', () => {
    it('shows nothing until the business switches its site on', async () => {
      const { owner, slug } = await shop('Hidden Rentals', { site: false });
      for (const path of ['', '/products', '/products/anything']) {
        const response = await anonymous().get(`/store/${slug}${path}`);
        expect([response.status, codeOf(response)], path).toEqual([404, 'STORE_NOT_FOUND']);
      }
      const signUp = await anonymous().post(`/store/${slug}/register`, {
        firstName: 'Maria',
        lastName: 'Santos',
        email: uniqueEmail('early'),
        phone: '09175550101',
        password: PASSWORD,
        acceptTerms: true,
      });
      expect([signUp.status, codeOf(signUp)]).toEqual([404, 'STORE_NOT_FOUND']);

      const settings = await ok<StorefrontSettings>(owner.get('/storefront/settings'));
      expect(settings).toMatchObject({ slug, enabled: false, visibleProducts: 1 });
      await owner.put('/storefront/settings', siteSettings).expect(200);
      const info = await ok<StoreInfo>(anonymous().get(`/store/${slug}`));
      expect(info).toMatchObject({
        slug,
        name: 'Hidden Rentals',
        tagline: 'Cars for every trip',
        currency: 'PHP',
        timezone: 'Asia/Manila',
        onlineBooking: true,
      });
      expect(info.branches).toHaveLength(1);

      // Switched off again, it is gone again; so is the account area behind it.
      const { browser } = await shopper(slug);
      await owner.put('/storefront/settings', { ...siteSettings, enabled: false }).expect(200);
      expect((await anonymous().get(`/store/${slug}`)).status).toBe(404);
      expect((await browser.get(`/portal/${slug}/session`)).status).toBe(404);
    });

    it('hides a business that is suspended, and never answers for an unknown address', async () => {
      const { tenantId, slug } = await shop('Suspended Rentals');
      expect((await anonymous().get(`/store/${slug}`)).status).toBe(200);
      await t.platform.tenant.update({ where: { id: tenantId }, data: { status: 'SUSPENDED' } });
      expect((await anonymous().get(`/store/${slug}`)).status).toBe(404);
      expect((await anonymous().get(`/store/${slug}/products`)).status).toBe(404);
      await t.platform.tenant.update({ where: { id: tenantId }, data: { status: 'ACTIVE' } });

      expect((await anonymous().get('/store/no-such-business-here')).status).toBe(404);
      expect((await anonymous().get('/store/..%2Fauth')).status).toBeGreaterThanOrEqual(400);
    });

    it('needs a sign-in for the account area, and no staff role opens it', async () => {
      const { owner, slug } = await shop('Account Area Rentals');
      expect((await anonymous().get(`/portal/${slug}/session`)).status).toBe(401);
      expect((await anonymous().get(`/portal/${slug}/bookings`)).status).toBe(401);
      // The owner is signed in, but is not a customer of their own business.
      const asOwner = await session(owner, slug);
      expect(asOwner).toMatchObject({ customer: null, join: 'NEW' });
      const list = await owner.get(`/portal/${slug}/bookings`);
      expect([list.status, codeOf(list)]).toEqual([403, 'CUSTOMER_PROFILE_REQUIRED']);
    });
  });

  // -------------------------------------------------------------------------
  describe('the catalogue', () => {
    it('lists what is on offer and nothing internal', async () => {
      const { owner, slug, car, category, tags } = await shop('Catalogue Rentals');
      const draft = await created<ProductDetail>(owner, '/products', {
        categoryId: category.id,
        name: unique('Unreleased'),
        inventoryModel: 'SERIALIZED',
      });

      const list = await anonymous().get(`/store/${slug}/products`).expect(200);
      const cards: StoreProductCard[] = list.body.data;
      expect(cards.map((card) => card.id)).toEqual([car.id]);
      expect(cards[0]).toMatchObject({
        name: car.name,
        summary: 'A compact sedan that seats five.',
        inventoryModel: 'SERIALIZED',
        fromPrice: { amount: '100.00', unit: 'HOUR' },
        imagePath: null,
      });
      expect(list.body.meta.pagination).toMatchObject({ total: 1, page: 1 });

      const detail = await ok<StoreProductDetail>(
        anonymous().get(`/store/${slug}/products/${cards[0]!.slug}`),
      );
      expect(detail.prices.map((price) => [price.unit, price.amount])).toEqual(
        expect.arrayContaining([
          ['HOUR', '100.00'],
          ['DAY', '1000.00'],
        ]),
      );
      expect(detail.branches).toHaveLength(1);
      // Unit tags, counts and anything about who owns what stay inside the business.
      const text = JSON.stringify([list.body, detail]);
      for (const tag of tags) expect(text).not.toContain(tag);
      expect(text).not.toMatch(/tenantId|replacementValue|assetTag|createdBy/);

      expect((await anonymous().get(`/store/${slug}/products/${draft.slug}`)).status).toBe(404);
      const search = await anonymous().get(`/store/${slug}/products?q=zzzz-nothing`).expect(200);
      expect(search.body.data).toEqual([]);
      const byCategory = await anonymous()
        .get(`/store/${slug}/products?category=${category.slug}&sort=price_asc`)
        .expect(200);
      expect(byCategory.body.data).toHaveLength(1);
    });

    it('never shows one business’s products on another’s site', async () => {
      const first = await shop('First Catalogue');
      const second = await shop('Second Catalogue');
      const cards: StoreProductCard[] = (
        await anonymous().get(`/store/${second.slug}/products`).expect(200)
      ).body.data;
      expect(cards.map((card) => card.id)).toEqual([second.car.id]);
      const theirs = await ok<StoreProductDetail>(
        anonymous().get(`/store/${first.slug}/products/${first.car.slug}`),
      );
      expect(theirs.id).toBe(first.car.id);
      // The same product asked for through the other address does not exist.
      if (first.car.slug !== second.car.slug) {
        expect(
          (await anonymous().get(`/store/${second.slug}/products/${first.car.slug}`)).status,
        ).toBe(404);
      }
      const check = await anonymous().get(
        `/store/${second.slug}/availability?productId=${first.car.id}&branchId=${first.main.id}` +
          `&startsAt=${encodeURIComponent(at('2027-03-01'))}&endsAt=${encodeURIComponent(at('2027-03-03'))}`,
      );
      expect(check.status).toBeGreaterThanOrEqual(404);
      const quote = await anonymous().post(`/store/${second.slug}/quote`, {
        productId: first.car.id,
        branchId: first.main.id,
        startsAt: at('2027-03-01'),
        endsAt: at('2027-03-03'),
      });
      expect(quote.status).toBeGreaterThanOrEqual(404);
    });
  });

  // -------------------------------------------------------------------------
  describe('availability and prices for visitors', () => {
    const period = `startsAt=${encodeURIComponent(at('2027-03-01'))}&endsAt=${encodeURIComponent(at('2027-03-03'))}`;

    it('says whether a period is free without giving stock away', async () => {
      const { owner, slug, car, main, wants } = await shop('Availability Rentals');
      const path = `/store/${slug}/availability?productId=${car.id}&branchId=${main.id}&${period}`;
      const free = await ok<StoreAvailability>(anonymous().get(path));
      expect(free).toMatchObject({ canBook: true, available: 2, requested: 1, reasons: [] });

      const customer = await created<CustomerInfo>(owner, '/customers', {
        firstName: 'Walk',
        lastName: 'In',
        phone: '09171234567',
      });
      for (let i = 0; i < 2; i += 1) {
        await created(owner, '/bookings', { ...wants(), customerId: customer.id });
      }
      const full = await ok<StoreAvailability>(anonymous().get(path));
      expect(full).toMatchObject({ canBook: false, available: 0 });
      expect(full.reasons.length).toBeGreaterThan(0);
      expect(JSON.stringify(full)).not.toMatch(/Walk|BK-/);

      const calendar = await ok<StoreCalendar>(
        anonymous().get(
          `/store/${slug}/calendar?productId=${car.id}&branchId=${main.id}&month=2027-03`,
        ),
      );
      expect(calendar.days).toHaveLength(31);
      const day = (date: string) => calendar.days.find((entry) => entry.date === date)?.status;
      expect([day('2027-03-01'), day('2027-03-02'), day('2027-03-10')]).toEqual([
        'FULL',
        'FULL',
        'FREE',
      ]);
      const past = await ok<StoreCalendar>(
        anonymous().get(
          `/store/${slug}/calendar?productId=${car.id}&branchId=${main.id}&month=2026-01`,
        ),
      );
      expect(new Set(past.days.map((entry) => entry.status))).toEqual(new Set(['PAST']));
    });

    it('prices a rental, and takes the customer group from the record only', async () => {
      const { owner, slug, car, main } = await shop('Quote Rentals');
      await created(owner, '/pricing-rules', {
        name: 'Members',
        type: 'CUSTOMER',
        adjustmentPercent: '-10',
        conditions: { customerTag: 'Member' },
      });
      const body = {
        productId: car.id,
        branchId: main.id,
        startsAt: at('2027-03-01'),
        endsAt: at('2027-03-03'),
      };
      const open = await ok<StoreQuote>(
        anonymous().post(`/store/${slug}/quote`, { ...body, customerTag: 'Member' }),
      );
      expect(open.breakdown.subtotal).toBe('2000.00');
      expect(open.breakdown.discounts).toEqual([]);

      const { browser, email } = await shopper(slug);
      const asStranger = await ok<StoreQuote>(
        browser.post(`/portal/${slug}/quote`, { ...body, customerTag: 'Member' }),
      );
      expect(asStranger.breakdown.discounts).toEqual([]);

      // Staff put the customer in the group; only then does the price change.
      await t.platform.customer.updateMany({ where: { email }, data: { groupTag: 'Member' } });
      const asMember = await ok<StoreQuote>(browser.post(`/portal/${slug}/quote`, body));
      expect(asMember.breakdown.discounts.map((line) => line.amount)).toEqual(['-200.00']);
      const booking = await ok(
        book(browser, slug, {
          branchId: main.id,
          startsAt: body.startsAt,
          endsAt: body.endsAt,
          items: [{ productId: car.id }],
          acceptPolicies: true,
        }),
        201,
      );
      expect(booking.rentalCharges).toBe('1800.00');
    });

    it('shows the slots of a court, with closed days closed', async () => {
      const { owner, slug, main } = await shop('Court Rentals');
      const category = await created<CategoryDetail>(owner, '/categories', {
        name: unique('Courts'),
        inventoryModel: 'RESOURCE',
      });
      const court = await created<ProductDetail>(owner, '/products', {
        categoryId: category.id,
        name: unique('Badminton'),
        inventoryModel: 'RESOURCE',
      });
      await owner.patch(`/products/${court.id}/status`, { status: 'ACTIVE' }).expect(200);
      await owner
        .put(`/products/${court.id}/rates`, { rates: [{ unit: 'HOUR', amount: '200' }] })
        .expect(200);
      const resource = await created<{ id: string }>(owner, '/resources', {
        productId: court.id,
        branchId: main.id,
        code: unique('CT').toUpperCase(),
        name: 'Court 1',
      });
      // Open Monday to Friday, 08:00 to 12:00, in one-hour slots.
      const windows = [0, 1, 2, 3, 4].map((dayOfWeek) => ({
        dayOfWeek,
        opens: '08:00',
        closes: '12:00',
        slotMinutes: 60,
      }));
      await owner.put(`/resources/${resource.id}/schedule`, { windows }).expect(200);

      const slotsOn = (date: string) =>
        ok<StoreDaySlots>(
          anonymous().get(
            `/store/${slug}/slots?productId=${court.id}&branchId=${main.id}&date=${date}`,
          ),
        );
      // 1 March 2027 is a Monday.
      const monday = await slotsOn('2027-03-01');
      expect(monday.slots).toHaveLength(4);
      expect(monday.slots.every((slot) => slot.free === 1)).toBe(true);

      const { browser } = await shopper(slug);
      await ok(
        book(browser, slug, {
          branchId: main.id,
          startsAt: at('2027-03-01', '09:00'),
          endsAt: at('2027-03-01', '10:00'),
          items: [{ productId: court.id }],
          acceptPolicies: true,
        }),
        201,
      );
      const after = await slotsOn('2027-03-01');
      expect(after.slots.map((slot) => slot.free)).toEqual([1, 0, 1, 1]);
      // The same hour cannot be had twice, whoever asks.
      const second = await shopper(slug);
      const clash = await book(second.browser, slug, {
        branchId: main.id,
        startsAt: at('2027-03-01', '09:00'),
        endsAt: at('2027-03-01', '10:00'),
        items: [{ productId: court.id }],
        acceptPolicies: true,
      });
      expect(clash.status).toBe(409);

      const sunday = await slotsOn('2027-03-07');
      expect(sunday.slots).toEqual([]);

      // A holiday closes the day wherever the booking rules would refuse it: bookings
      // that keep to opening hours cannot be made on one, so no slot is offered and the
      // calendar says closed. Without that rule the holiday changes nothing.
      const calendarDay = async (date: string) =>
        (
          await ok<StoreCalendar>(
            anonymous().get(
              `/store/${slug}/calendar?productId=${court.id}&branchId=${main.id}&month=${date.slice(0, 7)}`,
            ),
          )
        ).days.find((entry) => entry.date === date)?.status;
      await created(owner, '/business/holidays', { date: '2027-03-03', name: 'Founding day' });
      expect((await slotsOn('2027-03-03')).slots).toHaveLength(4);
      expect(await calendarDay('2027-03-03')).toBe('FREE');

      await owner.put('/rental-rules', { values: { withinBusinessHours: true } }).expect(200);
      const holiday = await slotsOn('2027-03-03');
      expect(holiday.slots).toEqual([]);
      expect(holiday.closedReason).toBe('The business is closed on this day.');
      expect(await calendarDay('2027-03-03')).toBe('CLOSED');
      // The day after is untouched, and booking the holiday is refused as the calendar says.
      expect(await calendarDay('2027-03-04')).toBe('FREE');
      expect((await slotsOn('2027-03-04')).slots).toHaveLength(4);
      const refused = await book(second.browser, slug, {
        branchId: main.id,
        startsAt: at('2027-03-03', '09:00'),
        endsAt: at('2027-03-03', '10:00'),
        items: [{ productId: court.id }],
        acceptPolicies: true,
      });
      expect(refused.status).toBeGreaterThanOrEqual(400);
    });
  });

  // -------------------------------------------------------------------------
  describe('customer accounts', () => {
    it('signs a new customer up, and holds booking back until the email is confirmed', async () => {
      const { owner, slug, wants } = await shop('Sign Up Rentals');
      const { browser, email } = await shopper(slug, { verify: false });

      const before = await session(browser, slug);
      expect(before).toMatchObject({
        store: { slug },
        user: { email, emailVerified: false },
        customer: { firstName: 'Maria', lastName: 'Santos', phone: '09175550101', blocked: false },
        join: null,
      });
      expect(before.cannotBookReason).toMatch(/Confirm your email/);
      // The business sees the new customer among its own.
      const found: CustomerInfo[] = (
        await owner.get(`/customers?q=${encodeURIComponent(email)}`).expect(200)
      ).body.data;
      expect(found.map((customer) => customer.email)).toEqual([email]);

      const early = await book(browser, slug, wants());
      expect([early.status, codeOf(early)]).toEqual([403, 'EMAIL_NOT_VERIFIED']);

      await confirmEmail(email);
      expect((await session(browser, slug)).cannotBookReason).toBeNull();
      expect((await book(browser, slug, wants())).status).toBe(201);

      const again = await anonymous().post(`/store/${slug}/register`, {
        firstName: 'Someone',
        lastName: 'Else',
        email,
        phone: '09175550102',
        password: PASSWORD,
        acceptTerms: true,
      });
      expect([again.status, codeOf(again)]).toEqual([409, 'EMAIL_TAKEN']);

      // A customer sign-in opens nothing on the staff side.
      for (const path of ['/bookings', '/customers', '/payments', '/storefront/settings']) {
        expect((await browser.get(path)).status, path).toBe(403);
      }
    });

    it('hands over a record the business already holds only to the proven owner of its email', async () => {
      const { owner, slug, wants } = await shop('Claim Rentals');
      const email = uniqueEmail('regular');
      const held = await created<CustomerInfo>(owner, '/customers', {
        firstName: 'Regular',
        lastName: 'Renter',
        email,
        phone: '09171234567',
      });
      const earlier = await created<BookingDetail>(owner, '/bookings', {
        ...wants(),
        customerId: held.id,
      });

      // Anyone can type that address into the sign-up form.
      const { browser } = await shopper(slug, { verify: false, email });
      const waiting = await session(browser, slug);
      expect(waiting).toMatchObject({ customer: null, join: 'VERIFY_EMAIL' });
      const peek = await browser.get(`/portal/${slug}/bookings`);
      expect([peek.status, codeOf(peek)]).toEqual([403, 'CUSTOMER_PROFILE_REQUIRED']);
      expect((await browser.get(`/portal/${slug}/bookings/${earlier.id}`)).status).toBe(403);
      expect((await browser.get(`/portal/${slug}/dashboard`)).status).toBe(403);
      const push = await browser.post(`/portal/${slug}/join`, {
        phone: '09175550101',
        acceptTerms: true,
      });
      expect([push.status, codeOf(push)]).toEqual([403, 'EMAIL_NOT_VERIFIED']);
      const row = () => t.platform.customer.findUniqueOrThrow({ where: { id: held.id } });
      expect((await row()).userId).toBeNull();
      // No second record under the same address was made on the side.
      expect(await t.platform.customer.count({ where: { email } })).toBe(1);

      await confirmEmail(email);
      const joined = await ok<PortalSession>(
        browser.post(`/portal/${slug}/join`, { phone: '09175550101', acceptTerms: true }),
      );
      expect(joined).toMatchObject({ customer: { id: held.id, firstName: 'Regular' }, join: null });
      expect((await row()).userId).toBe(browser.context!.user.id);
      // The phone number the business recorded is kept.
      expect(joined.customer!.phone).toBe('09171234567');
      const list: PortalBookingSummary[] = (
        await browser.get(`/portal/${slug}/bookings`).expect(200)
      ).body.data;
      expect(list.map((entry) => entry.id)).toEqual([earlier.id]);
    });

    it('lets one sign-in be a separate customer of two businesses', async () => {
      const first = await shop('First Shop');
      const second = await shop('Second Shop');
      const { browser } = await shopper(first.slug);
      const booking = await ok(book(browser, first.slug, first.wants()), 201);

      const elsewhere = await session(browser, second.slug);
      expect(elsewhere).toMatchObject({ customer: null, join: 'NEW' });
      const refused = await book(browser, second.slug, second.wants());
      expect([refused.status, codeOf(refused)]).toEqual([403, 'CUSTOMER_PROFILE_REQUIRED']);

      const joined = await ok<PortalSession>(
        browser.post(`/portal/${second.slug}/join`, { phone: '09175550109', acceptTerms: true }),
      );
      expect(joined.customer).toMatchObject({ firstName: 'Maria', phone: '09175550109' });
      // Joining twice changes nothing.
      const twice = await ok<PortalSession>(
        browser.post(`/portal/${second.slug}/join`, { phone: '09170000000', acceptTerms: true }),
      );
      expect(twice.customer!.id).toBe(joined.customer!.id);
      expect(twice.customer!.phone).toBe('09175550109');

      // Each business sees only its own record and its own bookings.
      expect(joined.customer!.id).not.toBe((await session(browser, first.slug)).customer!.id);
      expect((await browser.get(`/portal/${second.slug}/bookings`).expect(200)).body.data).toEqual(
        [],
      );
      expect((await browser.get(`/portal/${second.slug}/bookings/${booking.id}`)).status).toBe(404);
      expect((await browser.get(`/portal/${first.slug}/bookings/${booking.id}`)).status).toBe(200);
      const seenBySecond: CustomerInfo[] = (await second.owner.get('/customers').expect(200)).body
        .data;
      expect(seenBySecond.map((customer) => customer.id)).toEqual([joined.customer!.id]);
    });

    it('keeps a customer’s details and addresses their own', async () => {
      const { slug } = await shop('Profile Rentals');
      const { browser } = await shopper(slug);
      const other = await shopper(slug);

      const renamed = await ok<PortalProfile>(
        browser.put(`/portal/${slug}/profile`, {
          firstName: 'Maria Clara',
          lastName: 'Santos',
          companyName: '',
          phone: '09175550199',
        }),
      );
      expect(renamed).toMatchObject({ firstName: 'Maria Clara', phone: '09175550199' });

      const home = {
        label: 'Home',
        addressLine: '1 Mabini St',
        city: 'Makati',
        province: 'NCR',
        postalCode: '1200',
      };
      const first = await ok<PortalProfile>(browser.post(`/portal/${slug}/addresses`, home), 201);
      expect(first.addresses).toMatchObject([{ label: 'Home', isDefault: true, country: 'PH' }]);
      const second = await ok<PortalProfile>(
        browser.post(`/portal/${slug}/addresses`, { ...home, label: 'Office', isDefault: true }),
        201,
      );
      expect(second.addresses.map((address) => [address.label, address.isDefault])).toEqual([
        ['Office', true],
        ['Home', false],
      ]);

      const homeId = second.addresses.find((address) => address.label === 'Home')!.id;
      expect(
        (
          await other.browser.put(`/portal/${slug}/addresses/${homeId}`, {
            ...home,
            label: 'Mine now',
          })
        ).status,
      ).toBe(404);
      expect((await other.browser.delete(`/portal/${slug}/addresses/${homeId}`)).status).toBe(404);
      expect((await session(other.browser, slug)).customer!.addresses).toEqual([]);
      const removed = await ok<PortalProfile>(
        browser.delete(`/portal/${slug}/addresses/${homeId}`),
      );
      expect(removed.addresses.map((address) => address.label)).toEqual(['Office']);
    });
  });

  // -------------------------------------------------------------------------
  describe('booking online', () => {
    it('makes a booking that waits for the business and that staff can carry through', async () => {
      const { owner, slug, tenantId, wants } = await shop('Online Booking Rentals');
      const { browser } = await shopper(slug);

      const booking = await ok(
        book(browser, slug, { ...wants(), customerNote: 'Child seat please' }),
        201,
      );
      expect(booking).toMatchObject({
        status: 'PENDING',
        channel: 'ONLINE',
        totalAmount: '2000.00',
        customerNote: 'Child seat please',
        paymentInstructions: siteSettings.paymentInstructions,
      });
      expect(booking.reference).toMatch(/^BK-/);
      expect(booking.actions).toEqual(expect.arrayContaining(['cancel', 'request_reschedule']));
      expect(booking.actions).not.toContain('pay_online');
      // The units are held for a day while the business decides.
      const held = Date.parse(booking.holdExpiresAt!) - Date.now();
      expect(held).toBeGreaterThan(23 * 3_600_000);
      expect(held).toBeLessThanOrEqual(24 * 3_600_000 + 5_000);
      // Which unit was set aside is the business's affair.
      expect(JSON.stringify(booking)).not.toMatch(/assetTag|allocations|TAG-/);

      // Staff see it among their bookings, marked as made online.
      const queue: BookingSummary[] = (await owner.get('/bookings?status=PENDING').expect(200)).body
        .data;
      expect(queue).toMatchObject([{ id: booking.id, channel: 'ONLINE' }]);
      const staffView = await ok<BookingDetail>(owner.get(`/bookings/${booking.id}`));
      expect(staffView.customer.displayName).toBe('Maria Santos');
      expect(staffView.items[0]!.allocations).toHaveLength(1);

      // Confirm, take payment, issue the agreement, hand over: the usual tools.
      await ok<BookingDetail>(owner.post(`/bookings/${booking.id}/confirm`, {}));
      const confirmed = await mine(browser, slug, booking.id);
      expect(confirmed.status).toBe('CONFIRMED');
      expect(confirmed.holdExpiresAt).toBeNull();
      expect(confirmed.actions).toEqual(
        expect.arrayContaining(['request_cancellation', 'request_reschedule', 'request_extension']),
      );
      expect(confirmed.actions).not.toContain('cancel');
      expect(confirmed.money.totalOutstanding).toBe(confirmed.money.totalDue);

      const payment = await ok<PaymentInfo>(
        owner.post(
          '/payments',
          { bookingId: booking.id, method: 'CASH', amount: confirmed.money.totalDue },
          { 'Idempotency-Key': randomUUID() },
        ),
        201,
      );
      const contract = await created<ContractInfo>(owner, `/bookings/${booking.id}/contracts`, {});
      await ok(owner.post(`/contracts/${contract.id}/acknowledge`, { signerName: 'Maria Santos' }));
      const rental = await created<RentalDetail>(owner, '/rentals', { bookingId: booking.id });

      const out = await mine(browser, slug, booking.id);
      expect(out).toMatchObject({
        status: 'CHECKED_OUT',
        outstanding: '0.00',
        rental: { status: rental.status, returnedAt: null },
      });
      expect(out.money.payments).toMatchObject([
        { id: payment.id, method: 'CASH', status: 'SUCCEEDED', amount: confirmed.money.totalDue },
      ]);
      expect(out.contracts).toMatchObject([{ id: contract.id, documentId: contract.document.id }]);
      expect(JSON.stringify(out)).not.toMatch(/recordedBy|verifiedBy|Olivia/);

      // The customer's own papers: the agreement and the receipt.
      const agreement = await ok<DownloadLink>(
        browser.post(`/portal/${slug}/documents/${contract.document.id}/download`, {}),
      );
      expect(agreement.mimeType).toBe('application/pdf');
      const file = await fetch(agreement.url);
      expect(file.status).toBe(200);
      expect(
        Buffer.from(await file.arrayBuffer())
          .subarray(0, 4)
          .toString(),
      ).toBe('%PDF');
      const receipt = await ok<DownloadLink>(
        browser.post(`/portal/${slug}/payments/${payment.id}/receipt`, {}),
      );
      expect(receipt.fileName).toMatch(/\.pdf$/);
      // Every download by the customer is on record.
      expect(
        await t.platform.documentDownload.count({
          where: { tenantId, userId: browser.context!.user.id },
        }),
      ).toBe(2);

      const dashboard = await ok<PortalDashboard>(browser.get(`/portal/${slug}/dashboard`));
      expect(dashboard).toMatchObject({ upcoming: [], totalOutstanding: '0.00', openRequests: 0 });
      expect(dashboard.active.map((entry) => entry.id)).toEqual([booking.id]);
      const views = async (view: string) =>
        (
          (await browser.get(`/portal/${slug}/bookings?view=${view}`).expect(200)).body
            .data as PortalBookingSummary[]
        ).map((entry) => entry.id);
      expect(await views('active')).toEqual([booking.id]);
      expect(await views('upcoming')).toEqual([]);
      expect(await views('past')).toEqual([]);
    });

    it('makes one booking when the form is sent twice', async () => {
      const { slug, tenantId, wants } = await shop('Double Click Rentals');
      const { browser } = await shopper(slug);
      const [first, second] = await Promise.all([
        book(browser, slug, wants()),
        book(browser, slug, wants()),
      ]);
      const made = [first, second].filter((reply) => reply.status === 201);
      expect(made.length).toBeGreaterThanOrEqual(1);
      for (const reply of [first, second]) expect([201, 409]).toContain(reply.status);
      // Sent again a moment later, it answers with the booking already made.
      const repeat = await ok(book(browser, slug, wants()), 201);
      expect(repeat.id).toBe(made[0]!.body.data.id);
      expect(await t.platform.booking.count({ where: { tenantId } })).toBe(1);
      // A different period is a different booking.
      const another = await ok(book(browser, slug, wants('2027-04-01', '2027-04-02')), 201);
      expect(another.id).not.toBe(repeat.id);
    });

    it('cannot take what is already taken, and cannot decide anything that is for staff', async () => {
      const { slug, car, wants, tenantId } = await shop('Rules Rentals');
      const one = await shopper(slug);
      const two = await shopper(slug);
      const three = await shopper(slug);
      await ok(book(one.browser, slug, wants()), 201);
      await ok(book(two.browser, slug, wants()), 201);
      // Two cars, two bookings: the third is refused by the same check staff bookings go through.
      const full = await book(three.browser, slug, wants());
      expect(full.status).toBe(409);
      expect(await t.platform.booking.count({ where: { tenantId } })).toBe(2);

      for (const extra of [
        { status: 'CONFIRMED' },
        { channel: 'STAFF' },
        { holdMinutes: 100_000 },
        { overrideRules: true },
        { customerId: randomUUID() },
      ]) {
        const reply = await book(three.browser, slug, {
          ...wants('2027-05-01', '2027-05-02'),
          ...extra,
        });
        expect(reply.status, JSON.stringify(extra)).toBe(422);
      }
      const past = await book(three.browser, slug, wants('2026-01-05', '2026-01-06'));
      expect(past.status).toBe(422);
      const unaccepted = await book(three.browser, slug, {
        ...wants('2027-05-01', '2027-05-02'),
        acceptPolicies: false,
      });
      expect(unaccepted.status).toBe(422);

      // A product that is no longer offered cannot be booked through an old page.
      await t.platform.rentalProduct.update({
        where: { id: car.id },
        data: { status: 'ARCHIVED' },
      });
      const gone = await book(three.browser, slug, wants('2027-05-01', '2027-05-02'));
      expect(gone.status).toBe(422);
    });

    it('refuses a blocked customer, a business that has stopped booking online, and a pile of requests', async () => {
      const { owner, slug, wants } = await shop('Limits Rentals');
      const { browser, email } = await shopper(slug);

      for (let month = 1; month <= 5; month += 1) {
        await ok(book(browser, slug, wants(`2027-0${month}-10`, `2027-0${month}-11`)), 201);
      }
      const sixth = await book(browser, slug, wants('2027-06-10', '2027-06-11'));
      expect([sixth.status, codeOf(sixth)]).toEqual([409, 'TOO_MANY_PENDING']);

      await t.platform.customer.updateMany({ where: { email }, data: { status: 'BLOCKED' } });
      const blocked = await book(browser, slug, wants('2027-06-10', '2027-06-11'));
      expect([blocked.status, codeOf(blocked)]).toEqual([403, 'CUSTOMER_BLOCKED']);
      expect((await session(browser, slug)).cannotBookReason).toMatch(/not taking bookings from/);
      await t.platform.customer.updateMany({ where: { email }, data: { status: 'ACTIVE' } });

      await owner
        .put('/storefront/settings', { ...siteSettings, onlineBookingEnabled: false })
        .expect(200);
      const info = await ok<StoreInfo>(anonymous().get(`/store/${slug}`));
      expect(info.onlineBooking).toBe(false);
      const fresh = await shopper(slug);
      const off = await book(fresh.browser, slug, wants('2027-07-10', '2027-07-11'));
      expect([off.status, codeOf(off)]).toEqual([409, 'ONLINE_BOOKING_OFF']);
    });

    it('follows the plan: browse-only, plain rates, or no site at all', async () => {
      const { owner, tenantId, slug, car, main, wants } = await shop('Starter Shop Rentals');
      await created(owner, '/pricing-rules', {
        name: 'Members',
        type: 'CUSTOMER',
        adjustmentPercent: '-10',
        conditions: { customerTag: 'Member' },
      });
      const { browser, email } = await shopper(slug);
      await t.platform.customer.updateMany({ where: { email }, data: { groupTag: 'Member' } });
      const body = {
        productId: car.id,
        branchId: main.id,
        startsAt: at('2027-03-01'),
        endsAt: at('2027-03-03'),
      };
      const withRule = await ok<StoreQuote>(browser.post(`/portal/${slug}/quote`, body));
      expect(withRule.breakdown.discounts.map((line) => line.amount)).toEqual(['-200.00']);

      // A plan with the site but neither online booking nor pricing rules.
      const subscription = await t.platform.subscription.findUniqueOrThrow({
        where: { tenantId },
        include: { plan: true },
      });
      const { id: _id, createdAt: _c, updatedAt: _u, ...plan } = subscription.plan;
      const siteOnly = await t.platform.subscriptionPlan.create({
        data: {
          ...plan,
          features: ['public_site'],
          key: `SITE_ONLY_${Date.now().toString(36).toUpperCase()}`,
          name: 'Site only',
          isPublic: false,
        },
      });
      await t.platform.subscription.update({ where: { tenantId }, data: { planId: siteOnly.id } });

      const info = await ok<StoreInfo>(anonymous().get(`/store/${slug}`));
      expect(info.onlineBooking).toBe(false);
      const refused = await book(browser, slug, wants('2027-07-10', '2027-07-11'));
      expect([refused.status, codeOf(refused)]).toEqual([409, 'ONLINE_BOOKING_OFF']);
      // The rule is still on record, but no longer changes the price.
      const plain = await ok<StoreQuote>(browser.post(`/portal/${slug}/quote`, body));
      expect(plain.breakdown.discounts).toEqual([]);
      expect(plain.breakdown.subtotal).toBe('2000.00');

      // On a plan without the site, its address answers as if nothing were there,
      // and the business cannot change the site's settings.
      await usePlan(tenantId, 'PROFESSIONAL');
      expect((await anonymous().get(`/store/${slug}`)).status).toBe(404);
      expect((await browser.get(`/portal/${slug}/session`)).status).toBe(404);
      const change = await owner.put('/storefront/settings', siteSettings);
      expect([change.status, change.body.error.code]).toEqual([403, 'FEATURE_NOT_IN_PLAN']);
      await usePlan(tenantId, 'ENTERPRISE');
      expect((await anonymous().get(`/store/${slug}`)).status).toBe(200);
      await t.platform.subscriptionPlan.delete({ where: { id: siteOnly.id } });
    });

    it('lets the customer cancel while it waits, and frees the unit', async () => {
      const { owner, slug, car, main, wants } = await shop('Cancel Rentals');
      const { browser } = await shopper(slug);
      const availability = async () =>
        (
          await ok<StoreAvailability>(
            anonymous().get(
              `/store/${slug}/availability?productId=${car.id}&branchId=${main.id}` +
                `&startsAt=${encodeURIComponent(at('2027-03-01'))}&endsAt=${encodeURIComponent(at('2027-03-03'))}`,
            ),
          )
        ).available;

      const waiting = await ok(book(browser, slug, wants()), 201);
      expect(await availability()).toBe(1);
      const cancelled = await ok<PortalBookingDetail>(
        browser.post(`/portal/${slug}/bookings/${waiting.id}/cancel`, { reason: 'Plans changed' }),
      );
      expect(cancelled).toMatchObject({ status: 'CANCELLED', actions: [] });
      expect(cancelled.cancellationReason).toMatch(/customer: Plans changed/);
      expect(await availability()).toBe(2);
      expect((await browser.post(`/portal/${slug}/bookings/${waiting.id}/cancel`, {})).status).toBe(
        409,
      );

      // Once the business has confirmed, cancelling is theirs to do.
      const kept = await ok(book(browser, slug, wants()), 201);
      await owner.post(`/bookings/${kept.id}/confirm`, {});
      const refused = await browser.post(`/portal/${slug}/bookings/${kept.id}/cancel`, {});
      expect(refused.status).toBe(409);
      expect((await mine(browser, slug, kept.id)).status).toBe('CONFIRMED');
    });

    it('starts an online payment once, for a confirmed booking of the customer’s own', async () => {
      const { owner, slug, wants } = await shop('Pay Online Rentals');
      const { browser } = await shopper(slug);
      const other = await shopper(slug);
      const booking = await ok(book(browser, slug, wants()), 201);
      const pay = (who: Browser, key: string = randomUUID()) =>
        who.post(
          `/portal/${slug}/bookings/${booking.id}/pay`,
          {},
          { 'Idempotency-Key': key },
        ) as Promise<Reply<PortalCheckout>>;

      const config = await ok<{ onlineProvider: string | null }>(owner.get('/payments/config'));
      if (config.onlineProvider === null) {
        const none = await pay(browser);
        expect([none.status, codeOf(none)]).toEqual([409, 'PROVIDER_UNAVAILABLE']);
        return;
      }
      expect((await pay(browser)).status).toBe(409);
      await owner.post(`/bookings/${booking.id}/confirm`, {});
      const ready = await mine(browser, slug, booking.id);
      expect(ready.actions).toContain('pay_online');

      expect((await browser.post(`/portal/${slug}/bookings/${booking.id}/pay`, {})).status).toBe(
        400,
      );
      expect((await pay(other.browser)).status).toBe(404);
      const checkout = await ok(pay(browser));
      expect(checkout).toMatchObject({ amount: ready.money.totalOutstanding, currency: 'PHP' });
      // A second click, even with a new key, returns the checkout already open.
      const again = await ok(pay(browser));
      expect(again.paymentId).toBe(checkout.paymentId);
      // Nothing counts as paid until the gateway says so.
      const after = await mine(browser, slug, booking.id);
      expect(after.money.totalPaid).toBe('0.00');
      expect(after.money.payments).toMatchObject([{ id: checkout.paymentId, status: 'PENDING' }]);
      const early = await browser.post(
        `/portal/${slug}/payments/${checkout.paymentId}/receipt`,
        {},
      );
      expect(early.status).toBe(409);
    });
  });

  // -------------------------------------------------------------------------
  describe('a customer sees only their own records', () => {
    it('answers for another customer’s booking, money, papers and requests as if they did not exist', async () => {
      const { owner, slug, wants } = await shop('Private Rentals');
      const alice = await shopper(slug);
      const bob = await shopper(slug);

      const booking = await ok(book(alice.browser, slug, wants()), 201);
      await owner.post(`/bookings/${booking.id}/confirm`, {});
      const payment = await ok<PaymentInfo>(
        owner.post(
          '/payments',
          { bookingId: booking.id, method: 'CASH', amount: '500' },
          { 'Idempotency-Key': randomUUID() },
        ),
        201,
      );
      const contract = await created<ContractInfo>(owner, `/bookings/${booking.id}/contracts`, {});
      const asked = await ok<PortalRequest>(
        alice.browser.post(`/portal/${slug}/requests`, {
          type: 'CANCELLATION',
          bookingId: booking.id,
          message: 'I can no longer travel that week.',
        }),
        201,
      );
      const receipt = await ok<DownloadLink>(
        alice.browser.post(`/portal/${slug}/payments/${payment.id}/receipt`, {}),
      );
      expect(receipt.url).toMatch(/^http/);
      const receiptDocument = (await mine(alice.browser, slug, booking.id)).money.payments[0]!
        .receipt!.documentId;

      const b = bob.browser;
      const portal = `/portal/${slug}`;
      const attempts: [string, Promise<Reply<unknown>> | PromiseLike<Reply<unknown>>][] = [
        ['read booking', b.get(`${portal}/bookings/${booking.id}`)],
        ['cancel booking', b.post(`${portal}/bookings/${booking.id}/cancel`, {})],
        [
          'pay booking',
          b.post(`${portal}/bookings/${booking.id}/pay`, {}, { 'Idempotency-Key': randomUUID() }),
        ],
        ['receipt', b.post(`${portal}/payments/${payment.id}/receipt`, {})],
        ['agreement', b.post(`${portal}/documents/${contract.document.id}/download`, {})],
        ['receipt file', b.post(`${portal}/documents/${receiptDocument}/download`, {})],
        ['withdraw request', b.post(`${portal}/requests/${asked.id}/withdraw`, {})],
      ];
      for (const [what, attempt] of attempts) {
        const reply = await attempt;
        // 404, or 409 where online payment is switched off before anything is looked up.
        expect([404, 409], what).toContain(reply.status);
        expect(JSON.stringify(reply.body), what).not.toContain(booking.reference);
      }
      expect((await b.get(`${portal}/bookings/${booking.id}`)).status).toBe(404);
      expect((await b.post(`${portal}/payments/${payment.id}/receipt`, {})).status).toBe(404);
      expect(
        (await b.post(`${portal}/documents/${contract.document.id}/download`, {})).status,
      ).toBe(404);

      // Asking about someone else's booking is refused as a booking that is not there.
      const pry = await b.post(`${portal}/requests`, {
        type: 'SUPPORT',
        bookingId: booking.id,
        message: 'What is this booking about?',
      });
      expect(pry.status).toBe(422);

      expect((await b.get(`${portal}/bookings`).expect(200)).body.data).toEqual([]);
      expect((await b.get(`${portal}/requests`).expect(200)).body.data).toEqual([]);
      expect(await ok<PortalDashboard>(b.get(`${portal}/dashboard`))).toMatchObject({
        upcoming: [],
        active: [],
        totalOutstanding: '0.00',
        openRequests: 0,
      });
      // Nothing of Alice's changed.
      const still = await mine(alice.browser, slug, booking.id);
      expect(still.status).toBe('CONFIRMED');
      expect(still.requests).toMatchObject([{ id: asked.id, status: 'OPEN' }]);

      // Staff documents that are not the customer's papers stay out of reach even for the owner of the booking.
      const staffOnly = await t.platform.document.findFirst({
        where: { bookingId: booking.id, kind: { notIn: ['CONTRACT', 'RECEIPT'] } },
      });
      if (staffOnly) {
        expect(
          (await alice.browser.post(`${portal}/documents/${staffOnly.id}/download`, {})).status,
        ).toBe(404);
      }
    });

    it('does not let a customer of one business reach into another through its address', async () => {
      const first = await shop('Tenant One Rentals');
      const second = await shop('Tenant Two Rentals');
      const alice = await shopper(first.slug);
      const booking = await ok(book(alice.browser, first.slug, first.wants()), 201);
      await first.owner.post(`/bookings/${booking.id}/confirm`, {});
      const contract = await created<ContractInfo>(
        first.owner,
        `/bookings/${booking.id}/contracts`,
        {},
      );

      // Mallory is a real customer of the second business and of nobody else.
      const mallory = await shopper(second.slug);
      const m = mallory.browser;
      for (const slug of [first.slug, second.slug]) {
        const portal = `/portal/${slug}`;
        const expected = slug === first.slug ? 403 : 404;
        expect((await m.get(`${portal}/bookings/${booking.id}`)).status, slug).toBe(expected);
        expect(
          (await m.post(`${portal}/documents/${contract.document.id}/download`, {})).status,
          slug,
        ).toBe(expected);
        expect((await m.post(`${portal}/bookings/${booking.id}/cancel`, {})).status, slug).toBe(
          expected,
        );
      }
      // Booking the other business's product through her own business's address fails.
      const cross = await book(m, second.slug, first.wants());
      expect(cross.status).toBeGreaterThanOrEqual(404);
      expect(await t.platform.booking.count({ where: { tenantId: second.tenantId } })).toBe(0);

      // Staff of the second business see nothing of the first's customers or requests.
      await ok<PortalRequest>(
        alice.browser.post(`/portal/${first.slug}/requests`, {
          type: 'SUPPORT',
          message: 'Do you deliver to the airport?',
        }),
        201,
      );
      expect((await second.owner.get('/customer-requests').expect(200)).body.data).toEqual([]);
      expect((await second.owner.get(`/bookings/${booking.id}`)).status).toBe(404);
      const theirs: CustomerRequestInfo[] = (
        await first.owner.get('/customer-requests').expect(200)
      ).body.data;
      expect(theirs).toHaveLength(1);
      expect(
        (
          await second.owner.post(`/customer-requests/${theirs[0]!.id}/answer`, {
            outcome: 'RESOLVED',
            response: 'Yes.',
          })
        ).status,
      ).toBe(404);
    });
  });

  // -------------------------------------------------------------------------
  describe('requests', () => {
    it('carries a request from the customer to staff and the answer back, changing nothing by itself', async () => {
      const { owner, slug, wants } = await shop('Request Rentals');
      const { browser, email } = await shopper(slug);
      const booking = await ok(book(browser, slug, wants()), 201);
      const ask = (body: object) =>
        browser.post(`/portal/${slug}/requests`, body) as Promise<Reply<PortalRequest>>;

      // A booking that is still waiting is cancelled directly, and has no rental to extend.
      const tooEarly = await ask({
        type: 'EXTENSION',
        bookingId: booking.id,
        message: 'One more day please.',
        requestedEndsAt: at('2027-03-04'),
      });
      expect(tooEarly.status).toBe(409);
      await owner.post(`/bookings/${booking.id}/confirm`, {});

      const shorter = await ask({
        type: 'EXTENSION',
        bookingId: booking.id,
        message: 'One more day please.',
        requestedEndsAt: at('2027-03-02'),
      });
      expect(shorter.status).toBe(422);
      const move = await ok(
        ask({
          type: 'RESCHEDULE',
          bookingId: booking.id,
          message: 'Could we start a day later?',
          requestedStartsAt: at('2027-03-02'),
          requestedEndsAt: at('2027-03-04'),
        }),
        201,
      );
      expect(move).toMatchObject({
        type: 'RESCHEDULE',
        status: 'OPEN',
        booking: { id: booking.id, reference: booking.reference },
        response: '',
      });
      // The same thing cannot be asked twice while it waits.
      const twice = await ask({
        type: 'RESCHEDULE',
        bookingId: booking.id,
        message: 'Hello? Could we start a day later?',
        requestedStartsAt: at('2027-03-02'),
        requestedEndsAt: at('2027-03-04'),
      });
      expect(twice.status).toBe(409);
      const question = await ok(
        ask({ type: 'SUPPORT', message: 'Do you deliver to the airport?' }),
        201,
      );

      const detail = await mine(browser, slug, booking.id);
      expect(detail.actions).not.toContain('request_reschedule');
      expect(detail.actions).toContain('request_cancellation');
      // Asking moved nothing.
      expect([detail.startsAt, detail.status]).toEqual([booking.startsAt, 'CONFIRMED']);
      expect(
        (await ok<PortalDashboard>(browser.get(`/portal/${slug}/dashboard`))).openRequests,
      ).toBe(2);

      const inbox: CustomerRequestInfo[] = (
        await owner.get('/customer-requests?status=OPEN').expect(200)
      ).body.data;
      expect(inbox.map((entry) => entry.id)).toEqual([move.id, question.id]);
      expect(inbox[0]).toMatchObject({
        customer: { displayName: 'Maria Santos', email },
        bookingStatus: 'CONFIRMED',
        handledBy: null,
      });
      expect(await ok<{ open: number }>(owner.get('/customer-requests/open-count'))).toEqual({
        open: 2,
      });

      const answered = await ok<CustomerRequestInfo>(
        owner.post(`/customer-requests/${move.id}/answer`, {
          outcome: 'DECLINED',
          response: 'The car is booked on the 4th. We can offer the 5th instead.',
        }),
      );
      expect(answered).toMatchObject({ status: 'DECLINED', handledBy: { name: 'Olivia Owner' } });
      const second = await owner.post(`/customer-requests/${move.id}/answer`, {
        outcome: 'RESOLVED',
        response: 'Changed my mind.',
      });
      expect(second.status).toBe(409);

      const seen: PortalRequest[] = (await browser.get(`/portal/${slug}/requests`).expect(200)).body
        .data;
      const declined = seen.find((entry) => entry.id === move.id)!;
      expect(declined).toMatchObject({
        status: 'DECLINED',
        response: 'The car is booked on the 4th. We can offer the 5th instead.',
      });
      // Who answered is not the customer's business.
      expect(JSON.stringify(seen)).not.toMatch(/Olivia|handledBy/);
      expect((await browser.post(`/portal/${slug}/requests/${move.id}/withdraw`, {})).status).toBe(
        409,
      );

      const withdrawn = await ok<PortalRequest>(
        browser.post(`/portal/${slug}/requests/${question.id}/withdraw`, {}),
      );
      expect(withdrawn.status).toBe('WITHDRAWN');
      const late = await owner.post(`/customer-requests/${question.id}/answer`, {
        outcome: 'RESOLVED',
        response: 'Yes, for a fee.',
      });
      expect(late.status).toBe(409);
      // Answered, it can be asked again.
      expect(
        (
          await ask({
            type: 'RESCHEDULE',
            bookingId: booking.id,
            message: 'The 5th works for us.',
            requestedStartsAt: at('2027-03-05'),
            requestedEndsAt: at('2027-03-07'),
          })
        ).status,
      ).toBe(201);
    });
  });

  // -------------------------------------------------------------------------
  describe('pictures', () => {
    async function upload(browser: Browser, body: object, bytes = PNG): Promise<StoreImageInfo> {
      const ticket = await created<StoreImageTicket>(browser, '/storefront/images', {
        fileName: 'picture.png',
        mimeType: 'image/png',
        sizeBytes: bytes.byteLength,
        ...body,
      });
      const put = await fetch(ticket.upload.url, {
        method: 'PUT',
        headers: ticket.upload.headers,
        body: new Uint8Array(bytes),
      });
      expect(put.status, await put.text()).toBe(200);
      return ok<StoreImageInfo>(browser.post(`/storefront/images/${ticket.image.id}/complete`, {}));
    }
    const fetchImage = (path: string) => request(t.app.getHttpServer()).get(path).redirects(0);

    it('publishes a logo and product pictures, and serves them to anyone', async () => {
      const { owner, slug, car } = await shop('Picture Rentals');
      const other = await shop('Other Picture Rentals');

      const logo = await upload(owner, { kind: 'LOGO' });
      expect(logo.path).toBe(`/api/v1/store/${slug}/images/${logo.id}`);
      const first = await upload(owner, {
        kind: 'PRODUCT',
        productId: car.id,
        altText: 'Front view',
      });
      const second = await upload(owner, { kind: 'PRODUCT', productId: car.id });

      const info = await ok<StoreInfo>(anonymous().get(`/store/${slug}`));
      expect(info.logoPath).toBe(logo.path);
      const card: StoreProductCard = (await anonymous().get(`/store/${slug}/products`).expect(200))
        .body.data[0];
      expect(card.imagePath).toBe(first.path);
      const detail = await ok<StoreProductDetail>(
        anonymous().get(`/store/${slug}/products/${card.slug}`),
      );
      expect(detail.images.map((image) => [image.id, image.altText])).toEqual([
        [first.id, 'Front view'],
        [second.id, ''],
      ]);

      const redirect = await fetchImage(logo.path);
      expect(redirect.status).toBe(302);
      const file = await fetch(redirect.headers.location as string);
      expect(file.status).toBe(200);
      expect(file.headers.get('content-type')).toBe('image/png');
      expect(Buffer.from(await file.arrayBuffer()).equals(PNG)).toBe(true);
      // The same picture asked for through another business's address is not there.
      expect((await fetchImage(`/api/v1/store/${other.slug}/images/${logo.id}`)).status).toBe(404);
      expect((await other.owner.delete(`/storefront/images/${logo.id}`)).status).toBe(404);

      // A new logo replaces the old one.
      const newer = await upload(owner, { kind: 'LOGO' });
      expect((await fetchImage(logo.path)).status).toBe(404);
      expect((await ok<StoreInfo>(anonymous().get(`/store/${slug}`))).logoPath).toBe(newer.path);

      await owner.delete(`/storefront/images/${first.id}`).expect(204);
      expect((await fetchImage(first.path)).status).toBe(404);
      const left = await ok<StoreImageInfo[]>(owner.get(`/storefront/images?productId=${car.id}`));
      expect(left.map((image) => image.id)).toEqual([second.id]);
    });

    it('accepts only pictures, only what was announced, and only from someone allowed', async () => {
      const { owner, slug, car } = await shop('Strict Picture Rentals');
      const svg = await owner.post('/storefront/images', {
        kind: 'LOGO',
        fileName: 'logo.svg',
        mimeType: 'image/svg+xml',
        sizeBytes: 100,
      });
      expect(svg.status).toBe(422);

      // Announced but never sent: it cannot be published and is not served.
      const ticket = await created<StoreImageTicket>(owner, '/storefront/images', {
        kind: 'PRODUCT',
        productId: car.id,
        fileName: 'car.png',
        mimeType: 'image/png',
        sizeBytes: PNG.byteLength,
      });
      const early = await owner.post(`/storefront/images/${ticket.image.id}/complete`, {});
      expect(early.status).toBe(409);
      expect((await fetchImage(ticket.image.path)).status).toBe(404);
      const cards: StoreProductCard[] = (
        await anonymous().get(`/store/${slug}/products`).expect(200)
      ).body.data;
      expect(cards[0]!.imagePath).toBeNull();

      // A customer cannot upload anything.
      const { browser } = await shopper(slug);
      const asCustomer = await browser.post('/storefront/images', {
        kind: 'LOGO',
        fileName: 'logo.png',
        mimeType: 'image/png',
        sizeBytes: PNG.byteLength,
      });
      expect(asCustomer.status).toBe(403);
    });
  });

  // -------------------------------------------------------------------------
  describe('a domain of the business’s own', () => {
    const resolve = (host: string) =>
      anonymous().get(`/store-domains/resolve?host=${encodeURIComponent(host)}`);

    async function withDomains(name: string) {
      const made = await shop(name);
      const enterprise = await t.platform.subscriptionPlan.findFirstOrThrow({
        where: { key: 'ENTERPRISE' },
      });
      await t.platform.subscription.update({
        where: { tenantId: made.tenantId },
        data: { planId: enterprise.id },
      });
      return made;
    }

    it('is used only after its DNS record proves control', async () => {
      const { owner, slug, tenantId } = await withDomains('Domain Rentals');
      const domain = `${unique('rentals')}.example.com`;

      const added = await created<TenantDomainInfo>(owner, '/storefront/domains', {
        domain: domain.toUpperCase(),
      });
      expect(added).toMatchObject({
        domain,
        verified: false,
        record: { type: 'TXT', name: `_rentflow-verify.${domain}` },
      });
      expect(added.record.value).toMatch(/^rentflow-verify=[A-Za-z0-9_-]{20,}$/);
      expect((await resolve(domain)).status).toBe(404);

      const missing = await ok<TenantDomainInfo>(
        owner.post(`/storefront/domains/${added.id}/verify`, {}),
      );
      expect(missing.verified).toBe(false);
      expect(missing.lastCheckError).toMatch(/No TXT record/);
      dnsRecords.set(added.record.name, [['rentflow-verify=someone-elses-token']]);
      const wrong = await ok<TenantDomainInfo>(
        owner.post(`/storefront/domains/${added.id}/verify`, {}),
      );
      expect(wrong.verified).toBe(false);
      expect((await resolve(domain)).status).toBe(404);

      dnsRecords.set(added.record.name, [['v=spf1 -all'], [added.record.value]]);
      const verified = await ok<TenantDomainInfo>(
        owner.post(`/storefront/domains/${added.id}/verify`, {}),
      );
      expect(verified).toMatchObject({ verified: true, lastCheckError: '' });
      expect(await ok<{ slug: string }>(resolve(domain))).toEqual({ slug });
      expect(await ok<{ slug: string }>(resolve(`${domain}:3000`))).toEqual({ slug });

      // The record goes away: so does the domain, at the next check.
      dnsRecords.delete(added.record.name);
      await ok<TenantDomainInfo>(owner.post(`/storefront/domains/${added.id}/verify`, {}));
      expect((await resolve(domain)).status).toBe(404);

      // Verified again, then the plan no longer includes custom domains.
      dnsRecords.set(added.record.name, [[added.record.value]]);
      await ok<TenantDomainInfo>(owner.post(`/storefront/domains/${added.id}/verify`, {}));
      expect((await resolve(domain)).status).toBe(200);
      const starter = await t.platform.subscriptionPlan.findFirstOrThrow({
        where: { key: 'STARTER' },
      });
      await t.platform.subscription.update({ where: { tenantId }, data: { planId: starter.id } });
      expect((await resolve(domain)).status).toBe(404);
      const refused = await owner.post('/storefront/domains', { domain: 'second.example.com' });
      expect(refused.status).toBe(403);
      // Removing one is always allowed.
      await owner.delete(`/storefront/domains/${added.id}`).expect(204);
      expect((await owner.get('/storefront/domains').expect(200)).body.data).toEqual([]);
    });

    it('belongs to one business, and cannot be an address of the service itself', async () => {
      const first = await withDomains('Domain Owner Rentals');
      const second = await withDomains('Domain Taker Rentals');
      const domain = `${unique('shared')}.example.com`;
      const added = await created<TenantDomainInfo>(first.owner, '/storefront/domains', { domain });

      const taken = await second.owner.post('/storefront/domains', { domain });
      expect([taken.status, codeOf(taken)]).toEqual([409, 'DOMAIN_TAKEN']);
      expect((await second.owner.post(`/storefront/domains/${added.id}/verify`, {})).status).toBe(
        404,
      );
      expect((await second.owner.delete(`/storefront/domains/${added.id}`)).status).toBe(404);
      expect((await second.owner.get('/storefront/domains').expect(200)).body.data).toEqual([]);

      for (const bad of ['localhost', 'https://x.example.com', 'not a domain']) {
        expect((await first.owner.post('/storefront/domains', { domain: bad })).status, bad).toBe(
          422,
        );
      }
    });
  });
});
