import type {
  AvailabilityInfo,
  BlockInfo,
  BookingDetail,
  BookingSummary,
  BranchInfo,
  BusinessProfile,
  CategoryDetail,
  CustomerInfo,
  DaySlots,
  DiscountCodeInfo,
  InventoryDashboard,
  ProductDetail,
  TimelineInfo,
} from '@rentflow/types';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Browser, bootTestApp, inviteAndAccept, type TestApp } from './harness.js';

let sequence = 0;
const unique = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(sequence += 1)}`;
/** A Manila wall-clock time. 1 March 2027 is a Monday. */
const at = (date: string, time = '00:00') => `${date}T${time}:00+08:00`;
const iso = (date: string, time = '00:00') => new Date(at(date, time)).toISOString();

type Model = 'SERIALIZED' | 'QUANTITY' | 'RESOURCE';

describe('Customers, availability, and bookings', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.resetRateLimits();
  });

  const detailsOf = (response: {
    body: { error?: { details?: { path: string; message: string }[] } };
  }) => Object.fromEntries((response.body.error?.details ?? []).map((d) => [d.path, d.message]));

  async function created<T>(browser: Browser, path: string, body: object): Promise<T> {
    const response = await browser.post(path, body);
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body.data as T;
  }

  /** A fresh business with two branches, no tax, and one customer. */
  async function business(name: string) {
    const owner = new Browser(t);
    await owner.register(name);
    const tenantId = owner.context!.tenant!.id;
    await t.platform.subscription.update({ where: { tenantId }, data: { extraBranches: 5 } });
    await created(owner, '/branches', { code: 'NORTH', name: 'North branch' });
    const branches: BranchInfo[] = (await owner.get('/branches').expect(200)).body.data;
    const main = branches.find((branch) => branch.isDefault)!;
    const north = branches.find((branch) => branch.code === 'NORTH')!;
    const profile: BusinessProfile = (await owner.get('/business').expect(200)).body.data;
    await owner.put('/business', { ...profile, taxRate: '0', taxInclusive: false }).expect(200);
    const customer = await newCustomer(owner);
    return { owner, tenantId, main, north, customer };
  }

  const newCustomer = (owner: Browser, extra: object = {}) =>
    created<CustomerInfo>(owner, '/customers', {
      firstName: 'Carla',
      lastName: unique('Customer'),
      ...extra,
    });

  /** An active product of the given model with an hourly and a daily rate. */
  async function product(owner: Browser, model: Model, hourly = '100', daily = '1000') {
    const category = await created<CategoryDetail>(owner, '/categories', {
      name: unique('Category'),
      inventoryModel: model,
    });
    const made = await created<ProductDetail>(owner, '/products', {
      categoryId: category.id,
      name: unique(model === 'RESOURCE' ? 'Court' : model === 'QUANTITY' ? 'Chair' : 'Car'),
      inventoryModel: model,
    });
    await owner.patch(`/products/${made.id}/status`, { status: 'ACTIVE' }).expect(200);
    await owner
      .put(`/products/${made.id}/rates`, {
        rates: [
          { unit: 'HOUR', amount: hourly },
          { unit: 'DAY', amount: daily },
        ],
      })
      .expect(200);
    return made;
  }

  const asset = async (owner: Browser, productId: string, branchId: string) =>
    (
      await created<{ id: string; assetTag: string }>(owner, '/assets', {
        productId,
        branchId,
        assetTag: unique('TAG').toUpperCase(),
      })
    ).id;

  const court = async (owner: Browser, productId: string, branchId: string, name: string) =>
    (
      await created<{ id: string }>(owner, '/resources', {
        productId,
        branchId,
        code: unique('CT').toUpperCase(),
        name,
      })
    ).id;

  const book = (browser: Browser, body: object) => browser.post('/bookings', body);

  async function booked(browser: Browser, body: object) {
    const response = await book(browser, body);
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body.data as BookingDetail;
  }

  const getBooking = async (browser: Browser, id: string) =>
    (await browser.get(`/bookings/${id}`).expect(200)).body.data as BookingDetail;

  async function availability(browser: Browser, query: Record<string, string | number>) {
    const response = await browser.get('/availability').query(query);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return response.body.data as AvailabilityInfo;
  }

  const day = (date: string) => ({ startsAt: at(date, '09:00'), endsAt: at(date, '17:00') });

  // -------------------------------------------------------------------------
  describe('customers', () => {
    it('adds, finds, changes, and removes customers', async () => {
      const { owner } = await business('Customer Rentals');
      const email = `${unique('ana')}@example.test`;
      const ana = await created<CustomerInfo>(owner, '/customers', {
        firstName: 'Ana',
        lastName: 'Reyes',
        email: email.toUpperCase(),
        phone: '0917 555 0101',
        groupTag: 'VIP',
      });
      expect(ana).toMatchObject({
        displayName: 'Ana Reyes',
        email,
        status: 'ACTIVE',
        groupTag: 'VIP',
      });
      const firm = await created<CustomerInfo>(owner, '/customers', {
        type: 'COMPANY',
        firstName: 'Ben',
        companyName: 'Acme Events',
      });
      expect(firm.displayName).toBe('Acme Events');

      const duplicate = await owner.post('/customers', { firstName: 'Other', email });
      expect(duplicate.status).toBe(422);
      expect(detailsOf(duplicate).email).toMatch(/already has this email/);
      expect(
        detailsOf(await owner.post('/customers', { type: 'COMPANY', firstName: 'No company' })),
      ).toHaveProperty('companyName');

      const found = (await owner.get('/customers').query({ q: 'acme' }).expect(200)).body;
      expect(found.data.map((c: CustomerInfo) => c.id)).toEqual([firm.id]);
      expect(found.meta.pagination.total).toBe(1);
      const byPhone = (await owner.get('/customers').query({ q: '555 0101' }).expect(200)).body;
      expect(byPhone.data.map((c: CustomerInfo) => c.id)).toEqual([ana.id]);

      const archived = await owner
        .put(`/customers/${firm.id}`, { ...firm, status: 'ARCHIVED' })
        .expect(200);
      expect(archived.body.data.status).toBe('ARCHIVED');
      const listed = (await owner.get('/customers').expect(200)).body.data as CustomerInfo[];
      expect(listed.some((c) => c.id === firm.id)).toBe(false);

      await owner.delete(`/customers/${firm.id}`).expect(204);
      await owner.get(`/customers/${firm.id}`).expect(404);
    });

    it('keeps a customer who has bookings, and refuses bookings for blocked customers', async () => {
      const { owner, main, customer } = await business('Customer Guard Rentals');
      const car = await product(owner, 'SERIALIZED');
      await asset(owner, car.id, main.id);
      const body = {
        customerId: customer.id,
        branchId: main.id,
        ...day('2027-03-01'),
        items: [{ productId: car.id }],
      };
      await booked(owner, body);
      const refused = await owner.delete(`/customers/${customer.id}`);
      expect(refused.status).toBe(409);
      expect(refused.body.error.code).toBe('IN_USE');

      await owner.put(`/customers/${customer.id}`, { ...customer, status: 'BLOCKED' }).expect(200);
      const blocked = await book(owner, { ...body, ...day('2027-03-02') });
      expect(blocked.status).toBe(422);
      expect(detailsOf(blocked).customerId).toMatch(/blocked/);
    });
  });

  // -------------------------------------------------------------------------
  describe('booking individually tracked items', () => {
    it('creates a pending booking with a stored price, a unit, and history, then confirms it', async () => {
      const { owner, main, customer } = await business('Car Rentals');
      const car = await product(owner, 'SERIALIZED');
      const assetId = await asset(owner, car.id, main.id);

      const booking = await booked(owner, {
        customerId: customer.id,
        branchId: main.id,
        startsAt: at('2027-03-01', '09:00'),
        endsAt: at('2027-03-03', '09:00'),
        customerNote: 'Airport pickup',
        items: [{ productId: car.id }],
      });
      expect(booking.reference).toMatch(/^BK-[2-9A-HJ-NP-Z]{6}$/);
      expect(booking).toMatchObject({
        status: 'PENDING',
        channel: 'STAFF',
        currency: 'PHP',
        rentalCharges: '2000.00',
        depositAmount: '0.00',
        totalAmount: '2000.00',
        startsAt: iso('2027-03-01', '09:00'),
        endsAt: iso('2027-03-03', '09:00'),
        timezone: 'Asia/Manila',
        customerNote: 'Airport pickup',
        actions: ['confirm', 'reject', 'cancel', 'reschedule'],
      });
      expect(booking.items).toHaveLength(1);
      expect(booking.items[0]!.pricing.quote.breakdown.chargesTotal).toBe('2000.00');
      expect(booking.items[0]!.allocations).toMatchObject([
        { kind: 'ASSET', assetId, active: true, startsAt: iso('2027-03-01', '09:00') },
      ]);
      expect(booking.history.map((entry) => [entry.fromStatus, entry.toStatus])).toEqual([
        [null, 'PENDING'],
      ]);

      const confirmed: BookingDetail = (await owner.post(`/bookings/${booking.id}/confirm`, {}))
        .body.data;
      expect(confirmed.status).toBe('CONFIRMED');
      expect(confirmed.confirmedAt).not.toBeNull();
      expect(confirmed.actions).toEqual(['cancel', 'no_show', 'reschedule']);
      expect(confirmed.history[0]).toMatchObject({ fromStatus: 'PENDING', toStatus: 'CONFIRMED' });
      expect(confirmed.history[0]!.actor?.name).toBe('Olivia Owner');

      // The price is a snapshot: changing the rate afterwards does not change the booking.
      await owner
        .put(`/products/${car.id}/rates`, { rates: [{ unit: 'DAY', amount: '5000' }] })
        .expect(200);
      const later = await getBooking(owner, booking.id);
      expect(later.totalAmount).toBe('2000.00');
      expect(later.items[0]!.pricing.quote.breakdown.baseRate.amount).toBe('1000.00');

      const list = (await owner.get('/bookings').query({ q: booking.reference }).expect(200)).body;
      expect(list.data).toHaveLength(1);
      expect((list.data[0] as BookingSummary).itemSummary).toBe(car.name);
    });

    it('refuses an overlapping booking of the only item, and frees it on cancellation', async () => {
      const { owner, main, customer } = await business('One Car Rentals');
      const car = await product(owner, 'SERIALIZED');
      await asset(owner, car.id, main.id);
      const base = { customerId: customer.id, branchId: main.id, items: [{ productId: car.id }] };

      const first = await booked(owner, { ...base, ...day('2027-03-01') });
      const clash = await book(owner, {
        ...base,
        startsAt: at('2027-03-01', '16:00'),
        endsAt: at('2027-03-01', '20:00'),
      });
      expect(clash.status).toBe(409);
      expect(clash.body.error.code).toBe('NOT_AVAILABLE');
      expect(clash.body.error.message).toMatch(/not available for this period/);

      // Back to back is fine: periods are half-open.
      await booked(owner, {
        ...base,
        startsAt: at('2027-03-01', '17:00'),
        endsAt: at('2027-03-01', '20:00'),
      });

      const query = { productId: car.id, branchId: main.id, ...day('2027-03-01') };
      expect(await availability(owner, query)).toMatchObject({
        total: 1,
        available: 0,
        canBook: false,
      });

      const cancelled = await owner.post(`/bookings/${first.id}/cancel`, {
        reason: 'Changed plans',
      });
      expect(cancelled.body.data).toMatchObject({
        status: 'CANCELLED',
        cancellationReason: 'Changed plans',
        actions: [],
      });
      expect(cancelled.body.data.items[0].allocations).toEqual([]);
      const open = await availability(owner, { ...query, endsAt: at('2027-03-01', '17:00') });
      expect(open).toMatchObject({ available: 1, canBook: true });
      await booked(owner, { ...base, ...day('2027-03-01') });
    });

    it('keeps the cleaning and preparation time around a rental free', async () => {
      const { owner, main, customer } = await business('Buffer Rentals');
      const car = await product(owner, 'SERIALIZED');
      await asset(owner, car.id, main.id);
      await owner
        .put('/rental-rules', { values: { preparationMinutes: 30, cleaningMinutes: 60 } })
        .expect(200);
      const base = { customerId: customer.id, branchId: main.id, items: [{ productId: car.id }] };
      const first = await booked(owner, {
        ...base,
        startsAt: at('2027-03-01', '09:00'),
        endsAt: at('2027-03-01', '12:00'),
      });
      expect(first.items[0]!.allocations[0]).toMatchObject({
        startsAt: iso('2027-03-01', '08:30'),
        endsAt: iso('2027-03-01', '13:00'),
      });
      // 13:00 start needs 12:30 for preparation, which the first booking's cleaning holds.
      const tooSoon = await book(owner, {
        ...base,
        startsAt: at('2027-03-01', '13:00'),
        endsAt: at('2027-03-01', '15:00'),
      });
      expect(tooSoon.status).toBe(409);
      await booked(owner, {
        ...base,
        startsAt: at('2027-03-01', '13:30'),
        endsAt: at('2027-03-01', '15:00'),
      });
    });

    it('books the units staff choose, and only those', async () => {
      const { owner, main, north, customer } = await business('Pick Rentals');
      const car = await product(owner, 'SERIALIZED');
      const a = await asset(owner, car.id, main.id);
      const b = await asset(owner, car.id, main.id);
      const elsewhere = await asset(owner, car.id, north.id);
      const base = { customerId: customer.id, branchId: main.id, ...day('2027-03-01') };

      const chosen = await booked(owner, { ...base, items: [{ productId: car.id, unitIds: [b] }] });
      expect(chosen.items[0]!.allocations.map((unit) => unit.assetId)).toEqual([b]);

      const taken = await book(owner, { ...base, items: [{ productId: car.id, unitIds: [b] }] });
      expect(taken.status).toBe(409);
      expect(taken.body.error.message).toMatch(/is not free for this period/);

      const wrongBranch = await book(owner, {
        ...base,
        items: [{ productId: car.id, unitIds: [elsewhere] }],
      });
      expect(wrongBranch.status).toBe(422);
      expect(detailsOf(wrongBranch)).toHaveProperty('items.0.unitIds');

      const mismatch = await book(owner, {
        ...base,
        items: [{ productId: car.id, quantity: 2, unitIds: [a] }],
      });
      expect(detailsOf(mismatch)['items.0.unitIds']).toMatch(/as many units as the quantity/);

      // An item out of service is not offered.
      await owner.post(`/assets/${a}/status`, { status: 'MAINTENANCE', reason: 'Brake check' });
      const none = await book(owner, { ...base, items: [{ productId: car.id }] });
      expect(none.status).toBe(409);
    });

    it('enforces the rental rules unless someone allowed to overrides them', async () => {
      const { owner, main, customer } = await business('Rule Rentals');
      const car = await product(owner, 'SERIALIZED');
      await asset(owner, car.id, main.id);
      await asset(owner, car.id, main.id);
      await owner.put('/rental-rules', { values: { minDurationMinutes: 240 } }).expect(200);
      const short = {
        customerId: customer.id,
        branchId: main.id,
        startsAt: at('2027-03-01', '09:00'),
        endsAt: at('2027-03-01', '10:00'),
        items: [{ productId: car.id }],
      };
      const refused = await book(owner, short);
      expect(refused.status).toBe(422);
      expect(refused.body.error.code).toBe('RULES_BROKEN');
      expect(detailsOf(refused)['items.0']).toMatch(/shortest rental is 4 hours/);

      const forced = await booked(owner, { ...short, overrideRules: true });
      expect(forced.history[0]!.reason).toMatch(/outside the rental rules/);

      // Staff may request bookings, but not confirm them or override the rules.
      const staff = (await inviteAndAccept(t, owner, 'STAFF')).browser;
      expect((await book(staff, { ...short, overrideRules: true })).status).toBe(403);
      const long = { ...short, endsAt: at('2027-03-01', '14:00') };
      expect((await book(staff, { ...long, status: 'CONFIRMED' })).status).toBe(403);
      const requested = await booked(staff, long);
      expect(requested.status).toBe('PENDING');
      expect(requested.actions).toEqual([]);
      expect((await staff.post(`/bookings/${requested.id}/confirm`, {})).status).toBe(403);
      // A cashier can look but not book.
      const cashier = (await inviteAndAccept(t, owner, 'CASHIER')).browser;
      await cashier.get(`/bookings/${requested.id}`).expect(200);
      expect((await book(cashier, long)).status).toBe(403);
    });

    it('refuses products that cannot be booked and reports missing rates', async () => {
      const { owner, main, customer } = await business('Unbookable Rentals');
      const category = await created<CategoryDetail>(owner, '/categories', {
        name: unique('Category'),
        inventoryModel: 'SERIALIZED',
      });
      const draft = await created<ProductDetail>(owner, '/products', {
        categoryId: category.id,
        name: unique('Draft'),
        inventoryModel: 'SERIALIZED',
      });
      const base = { customerId: customer.id, branchId: main.id, ...day('2027-03-01') };
      const inactive = await book(owner, { ...base, items: [{ productId: draft.id }] });
      expect(detailsOf(inactive)['items.0.productId']).toMatch(/not active/);

      await owner.patch(`/products/${draft.id}/status`, { status: 'ACTIVE' }).expect(200);
      const noRate = await book(owner, { ...base, items: [{ productId: draft.id }] });
      expect(noRate.status).toBe(422);
      expect(noRate.body.error.code).toBe('NO_RATE');

      const car = await product(owner, 'SERIALIZED');
      const twice = await book(owner, {
        ...base,
        items: [{ productId: car.id }, { productId: car.id }],
      });
      expect(detailsOf(twice).items).toMatch(/each product once/);
      const backwards = await book(owner, {
        ...base,
        startsAt: at('2027-03-02'),
        endsAt: at('2027-03-01'),
        items: [{ productId: car.id }],
      });
      expect(detailsOf(backwards).endsAt).toMatch(/after the start/);
    });
  });

  // -------------------------------------------------------------------------
  describe('booking counted stock', () => {
    it('lets bookings overlap up to the units held, and no further', async () => {
      const { owner, main, customer } = await business('Chair Rentals');
      const chair = await product(owner, 'QUANTITY', '5', '10');
      await owner
        .post('/inventory/receive', { productId: chair.id, branchId: main.id, quantity: 10 })
        .then((response) => expect(response.status).toBe(200));
      const base = { customerId: customer.id, branchId: main.id };
      const chairs = (quantity: number) => [{ productId: chair.id, quantity }];

      const six = await booked(owner, { ...base, ...day('2027-03-01'), items: chairs(6) });
      expect(six.totalAmount).toBe('60.00');
      expect(six.items[0]!.allocations).toMatchObject([{ kind: 'QUANTITY', quantity: 6 }]);

      const five = await book(owner, {
        ...base,
        startsAt: at('2027-03-01', '16:00'),
        endsAt: at('2027-03-01', '20:00'),
        items: chairs(5),
      });
      expect(five.status).toBe(409);
      expect(five.body.error.message).toMatch(/Only 4 units .* are free .* 5 were asked for/);
      await booked(owner, { ...base, ...day('2027-03-01'), items: chairs(4) });

      const query = { productId: chair.id, branchId: main.id, ...day('2027-03-01') };
      expect(await availability(owner, query)).toMatchObject({
        total: 10,
        available: 0,
        units: [],
      });
      // Another day has all ten.
      const next = await availability(owner, { ...query, ...day('2027-03-02'), quantity: 10 });
      expect(next).toMatchObject({ available: 10, canBook: true });
      await booked(owner, { ...base, ...day('2027-03-02'), items: chairs(10) });

      // Stock cannot be taken away from under the bookings.
      const writeOff = await owner.post('/inventory/write-off', {
        productId: chair.id,
        branchId: main.id,
        quantity: 1,
        reason: 'Broken leg',
      });
      expect(writeOff.status).toBe(409);
      expect(writeOff.body.error.message).toMatch(/Bookings need 10 of these at once/);
    });

    it('needs stock at the branch', async () => {
      const { owner, main, north, customer } = await business('No Stock Rentals');
      const chair = await product(owner, 'QUANTITY');
      await owner.post('/inventory/receive', {
        productId: chair.id,
        branchId: main.id,
        quantity: 3,
      });
      const refused = await book(owner, {
        customerId: customer.id,
        branchId: north.id,
        ...day('2027-03-01'),
        items: [{ productId: chair.id }],
      });
      expect(detailsOf(refused)['items.0.productId']).toMatch(/no stock at this branch/);
    });
  });

  // -------------------------------------------------------------------------
  describe('booking resources', () => {
    async function courts(name: string) {
      const context = await business(name);
      const { owner, main } = context;
      const badminton = await product(owner, 'RESOURCE', '200', '2000');
      const one = await court(owner, badminton.id, main.id, 'Court 1');
      const two = await court(owner, badminton.id, main.id, 'Court 2');
      // Open Monday to Friday, 08:00 to 22:00, in one-hour slots.
      const windows = [0, 1, 2, 3, 4].map((dayOfWeek) => ({
        dayOfWeek,
        opens: '08:00',
        closes: '22:00',
        slotMinutes: 60,
      }));
      for (const id of [one, two]) {
        await owner.put(`/resources/${id}/schedule`, { windows }).expect(200);
      }
      const base = { customerId: context.customer.id, branchId: main.id };
      const slot = (date: string, from: string, to: string) => ({
        ...base,
        startsAt: at(date, from),
        endsAt: at(date, to),
        items: [{ productId: badminton.id }],
      });
      return { ...context, badminton, one, two, slot };
    }

    it('books a free court for a slot and never the same court twice', async () => {
      const { owner, main, badminton, one, two, slot } = await courts('Court Rentals');
      const first = await booked(owner, slot('2027-03-01', '18:00', '20:00'));
      expect(first.totalAmount).toBe('400.00');
      expect(first.items[0]!.allocations).toMatchObject([{ kind: 'RESOURCE', resourceId: one }]);
      // The second booking of the same time gets the other court.
      const second = await booked(owner, slot('2027-03-01', '19:00', '20:00'));
      expect(second.items[0]!.allocations[0]!.resourceId).toBe(two);
      const third = await book(owner, slot('2027-03-01', '19:00', '21:00'));
      expect(third.status).toBe(409);
      expect(third.body.error.code).toBe('NOT_AVAILABLE');

      const slots: DaySlots = (
        await owner
          .get('/availability/slots')
          .query({ productId: badminton.id, branchId: main.id, date: '2027-03-01' })
          .expect(200)
      ).body.data;
      expect(slots.timezone).toBe('Asia/Manila');
      expect(slots.resources.map((entry) => entry.resource.name)).toEqual(['Court 1', 'Court 2']);
      const freeAt = (index: number, time: string) =>
        slots.resources[index]!.slots.find((s) => s.startsAt === iso('2027-03-01', time))!.free;
      expect(slots.resources[0]!.slots).toHaveLength(14);
      expect([
        freeAt(0, '17:00'),
        freeAt(0, '18:00'),
        freeAt(0, '19:00'),
        freeAt(0, '20:00'),
      ]).toEqual([true, false, false, true]);
      expect([freeAt(1, '18:00'), freeAt(1, '19:00')]).toEqual([true, false]);
      // Closed at the weekend: no slots at all.
      const weekend: DaySlots = (
        await owner
          .get('/availability/slots')
          .query({ productId: badminton.id, branchId: main.id, date: '2027-03-06' })
          .expect(200)
      ).body.data;
      expect(weekend.resources.every((entry) => entry.slots.length === 0)).toBe(true);
    });

    it('keeps to the opening times of the resource', async () => {
      const { owner, main, badminton, slot } = await courts('Court Hours Rentals');
      const early = await book(owner, slot('2027-03-01', '06:00', '08:00'));
      expect(early.status).toBe(409);
      expect(early.body.error.message).toMatch(/It is open 08:00 to 22:00 on this day/);
      const saturday = await book(owner, slot('2027-03-06', '09:00', '10:00'));
      expect(saturday.body.error.message).toMatch(/not open on this day/);
      const offSlot = await book(owner, slot('2027-03-01', '09:30', '10:30'));
      expect(offSlot.body.error.message).toMatch(/start every 60 minutes from 08:00/);

      const check = await availability(owner, {
        productId: badminton.id,
        branchId: main.id,
        startsAt: at('2027-03-06', '09:00'),
        endsAt: at('2027-03-06', '10:00'),
      });
      expect(check).toMatchObject({ total: 2, available: 0, canBook: false });
      expect(check.scheduleIssues).toEqual(['It is not open on this day.']);
      // A manager can open up for a private event.
      await booked(owner, { ...slot('2027-03-06', '09:00', '10:00'), overrideRules: true });
    });

    it('blocks time on a resource, shows it on the timeline, and frees it again', async () => {
      const { owner, main, badminton, one, two, slot } = await courts('Block Rentals');
      const existing = await booked(owner, slot('2027-03-01', '08:00', '09:00'));
      expect(existing.items[0]!.allocations[0]!.resourceId).toBe(one);

      const overBooking = await owner.post('/availability/blocks', {
        resourceId: one,
        startsAt: at('2027-03-01', '08:00'),
        endsAt: at('2027-03-01', '12:00'),
        reason: 'Floor repair',
      });
      expect(overBooking.status).toBe(409);
      expect(overBooking.body.error.message).toMatch(/already takes part of this time/);

      const block = await created<BlockInfo>(owner, '/availability/blocks', {
        resourceId: one,
        startsAt: at('2027-03-01', '10:00'),
        endsAt: at('2027-03-01', '14:00'),
        reason: 'Floor repair',
      });
      expect(block.target).toMatchObject({ kind: 'RESOURCE', id: one, label: 'Court 1' });
      await created<BlockInfo>(owner, '/availability/blocks', {
        resourceId: two,
        startsAt: at('2027-03-01', '10:00'),
        endsAt: at('2027-03-01', '14:00'),
        reason: 'Floor repair',
      });
      expect((await book(owner, slot('2027-03-01', '11:00', '12:00'))).status).toBe(409);
      expect(
        detailsOf(
          await owner.post('/availability/blocks', {
            startsAt: at('2027-03-01', '10:00'),
            endsAt: at('2027-03-01', '14:00'),
            reason: 'Nothing chosen',
          }),
        ),
      ).toHaveProperty('resourceId');

      const timeline: TimelineInfo = (
        await owner
          .get('/availability/timeline')
          .query({ branchId: main.id, from: at('2027-03-01'), to: at('2027-03-02') })
          .expect(200)
      ).body.data;
      const row = timeline.rows.find((candidate) => candidate.id === one)!;
      expect(row).toMatchObject({ kind: 'RESOURCE', label: 'Court 1', capacity: 1 });
      expect(row.product.id).toBe(badminton.id);
      expect(
        row.entries.map((entry) => [entry.kind, entry.booking?.reference ?? entry.reason]),
      ).toEqual([
        ['RESOURCE', existing.reference],
        ['BLOCK', 'Floor repair'],
      ]);

      const blocks: BlockInfo[] = (
        await owner
          .get('/availability/blocks')
          .query({ after: at('2027-01-01') })
          .expect(200)
      ).body.data;
      expect(blocks).toHaveLength(2);
      await owner.delete(`/availability/blocks/${block.id}`).expect(204);
      await owner.delete(`/availability/blocks/${block.id}`).expect(404);
      const after = await booked(owner, slot('2027-03-01', '11:00', '12:00'));
      expect(after.items[0]!.allocations[0]!.resourceId).toBe(one);

      // A resource with history is kept.
      const removal = await owner.delete(`/resources/${one}`);
      expect(removal.status).toBe(409);
      expect(removal.body.error.code).toBe('IN_USE');
    });
  });

  // -------------------------------------------------------------------------
  describe('holds and status changes', () => {
    it('expires a hold that was not confirmed in time and releases its units', async () => {
      const { owner, main, customer } = await business('Hold Rentals');
      const car = await product(owner, 'SERIALIZED');
      await asset(owner, car.id, main.id);
      const body = {
        customerId: customer.id,
        branchId: main.id,
        ...day('2027-03-01'),
        holdMinutes: 15,
        items: [{ productId: car.id }],
      };
      const held = await booked(owner, body);
      expect(held.holdExpiresAt).not.toBeNull();
      expect((await book(owner, body)).status).toBe(409);

      // Time passes.
      await t.platform.booking.update({
        where: { id: held.id },
        data: { holdExpiresAt: new Date(Date.now() - 1000) },
      });
      const query = { productId: car.id, branchId: main.id, ...day('2027-03-01') };
      expect(await availability(owner, query)).toMatchObject({ available: 1, canBook: true });
      const expired = await getBooking(owner, held.id);
      expect(expired.status).toBe('EXPIRED');
      expect(expired.items[0]!.allocations).toEqual([]);
      expect(expired.history[0]).toMatchObject({
        fromStatus: 'PENDING',
        toStatus: 'EXPIRED',
        actor: null,
        reason: 'Not confirmed in time',
      });
      const late = await owner.post(`/bookings/${held.id}/confirm`, {});
      expect(late.status).toBe(409);
      expect(late.body.error.code).toBe('INVALID_STATUS');

      // Confirming in time clears the hold for good.
      const second = await booked(owner, body);
      const confirmed = await owner.post(`/bookings/${second.id}/confirm`, {});
      expect(confirmed.body.data).toMatchObject({ status: 'CONFIRMED', holdExpiresAt: null });
    });

    it('allows only the status changes that make sense', async () => {
      const { owner, main, customer } = await business('Status Rentals');
      const car = await product(owner, 'SERIALIZED');
      for (let i = 0; i < 3; i += 1) await asset(owner, car.id, main.id);
      const body = {
        customerId: customer.id,
        branchId: main.id,
        ...day('2027-03-01'),
        items: [{ productId: car.id }],
      };
      const act = (id: string, action: string, reason = '') =>
        owner.post(`/bookings/${id}/${action}`, { reason });

      const rejected = await booked(owner, body);
      expect((await act(rejected.id, 'no-show')).status).toBe(409);
      const afterReject = await act(rejected.id, 'reject', 'No licence');
      expect(afterReject.body.data).toMatchObject({
        status: 'REJECTED',
        cancellationReason: 'No licence',
      });
      for (const action of ['confirm', 'cancel', 'reject']) {
        expect((await act(rejected.id, action)).status).toBe(409);
      }

      const confirmed = await booked(owner, { ...body, status: 'CONFIRMED' });
      expect(confirmed.status).toBe('CONFIRMED');
      expect((await act(confirmed.id, 'reject')).status).toBe(409);
      // The rental has not started, so nobody has failed to show up yet.
      const early = await act(confirmed.id, 'no-show');
      expect(early.status).toBe(409);
      expect(early.body.error.message).toMatch(/only after its start time/);
      await t.platform.booking.update({
        where: { id: confirmed.id },
        data: {
          startsAt: new Date(Date.now() - 3_600_000),
          endsAt: new Date(Date.now() + 3_600_000),
        },
      });
      const noShow = await act(confirmed.id, 'no-show', 'Did not arrive');
      expect(noShow.body.data.status).toBe('NO_SHOW');
      expect(noShow.body.data.items[0].allocations).toEqual([]);

      const noted = await owner.post(`/bookings/${confirmed.id}/notes`, { body: 'Called twice.' });
      expect(noted.status).toBe(201);
      expect(noted.body.data.notes).toMatchObject([
        { body: 'Called twice.', author: { name: 'Olivia Owner' } },
      ]);
      await owner
        .post(`/bookings/${confirmed.id}/confirm`, {})
        .then((r) => expect(r.status).toBe(409));
      await owner.get('/bookings/00000000-0000-4000-8000-000000000000').expect(404);

      const byStatus = (await owner.get('/bookings').query({ status: 'NO_SHOW' }).expect(200)).body;
      expect(byStatus.data.map((b: BookingSummary) => b.id)).toEqual([confirmed.id]);
    });

    it('moves a booking, pricing it again and keeping its unit where it can', async () => {
      const { owner, main, customer } = await business('Move Rentals');
      const car = await product(owner, 'SERIALIZED');
      const a = await asset(owner, car.id, main.id);
      const b = await asset(owner, car.id, main.id);
      const base = { customerId: customer.id, branchId: main.id };
      const mine = await booked(owner, {
        ...base,
        ...day('2027-03-01'),
        status: 'CONFIRMED',
        items: [{ productId: car.id, unitIds: [b] }],
      });
      expect(mine.totalAmount).toBe('800.00');

      const moved = await owner.post(`/bookings/${mine.id}/reschedule`, {
        startsAt: at('2027-03-02', '09:00'),
        endsAt: at('2027-03-04', '09:00'),
        reason: 'Customer asked',
      });
      expect(moved.status, JSON.stringify(moved.body)).toBe(200);
      const after: BookingDetail = moved.body.data;
      expect(after).toMatchObject({
        status: 'CONFIRMED',
        startsAt: iso('2027-03-02', '09:00'),
        endsAt: iso('2027-03-04', '09:00'),
        totalAmount: '2000.00',
      });
      expect(after.items[0]!.allocations.map((unit) => unit.assetId)).toEqual([b]);
      expect(after.history[0]!.reason).toMatch(/^Moved from .* to .*\. Customer asked$/);
      // The old day is free again.
      expect(
        await availability(owner, { productId: car.id, branchId: main.id, ...day('2027-03-01') }),
      ).toMatchObject({ available: 2 });

      // Both cars are taken on the 10th: moving there fails and changes nothing.
      for (const unit of [a, b]) {
        await booked(owner, {
          ...base,
          ...day('2027-03-10'),
          items: [{ productId: car.id, unitIds: [unit] }],
        });
      }
      const blocked = await owner.post(`/bookings/${mine.id}/reschedule`, day('2027-03-10'));
      expect(blocked.status).toBe(409);
      const unchanged = await getBooking(owner, mine.id);
      expect(unchanged.startsAt).toBe(iso('2027-03-02', '09:00'));
      expect(unchanged.items[0]!.allocations.map((unit) => unit.assetId)).toEqual([b]);

      // Moving onto its own time is fine: it does not collide with itself.
      const overlap = await owner.post(`/bookings/${mine.id}/reschedule`, {
        startsAt: at('2027-03-03', '09:00'),
        endsAt: at('2027-03-05', '09:00'),
      });
      expect(overlap.status).toBe(200);

      const cancelled = await booked(owner, {
        ...base,
        ...day('2027-03-20'),
        items: [{ productId: car.id }],
      });
      await owner
        .post(`/bookings/${cancelled.id}/cancel`, {})
        .then((r) => expect(r.status).toBe(200));
      const closed = await owner.post(`/bookings/${cancelled.id}/reschedule`, day('2027-03-21'));
      expect(closed.status).toBe(409);
      expect(closed.body.error.code).toBe('INVALID_STATUS');
    });
  });

  // -------------------------------------------------------------------------
  describe('prices on bookings', () => {
    it('books several products at once, or none of them', async () => {
      const { owner, main, customer } = await business('Bundle Rentals');
      const car = await product(owner, 'SERIALIZED');
      const chair = await product(owner, 'QUANTITY', '5', '10');
      await asset(owner, car.id, main.id);
      await owner.post('/inventory/receive', {
        productId: chair.id,
        branchId: main.id,
        quantity: 4,
      });
      await owner
        .put('/rental-rules', { values: { depositType: 'FIXED', depositValue: '500' } })
        .expect(200);
      const seat = await created<{ id: string }>(owner, '/add-ons', {
        name: 'Child seat',
        pricingType: 'FLAT',
        amount: '150',
      });
      const base = { customerId: customer.id, branchId: main.id, ...day('2027-03-01') };

      const tooMany = await book(owner, {
        ...base,
        items: [{ productId: car.id }, { productId: chair.id, quantity: 5 }],
      });
      expect(tooMany.status).toBe(409);
      // The car was not left held by the failed booking.
      expect(
        await availability(owner, { productId: car.id, branchId: main.id, ...day('2027-03-01') }),
      ).toMatchObject({ available: 1 });
      expect((await owner.get('/bookings').expect(200)).body.data).toEqual([]);

      const both = await booked(owner, {
        ...base,
        items: [
          { productId: car.id, addOns: [{ addOnId: seat.id }] },
          { productId: chair.id, quantity: 4 },
        ],
      });
      // Car: 8 h × 100 + 150 seat = 950, deposit 500. Chairs: 4 × 10 = 40, deposit 4 × 500.
      expect(both.items.map((item) => [item.rentalCharges, item.depositAmount])).toEqual([
        ['950.00', '500.00'],
        ['40.00', '2000.00'],
      ]);
      expect(both).toMatchObject({
        rentalCharges: '990.00',
        depositAmount: '2500.00',
        totalAmount: '3490.00',
      });
      expect(both.itemSummary).toBe(`${car.name}, ${chair.name} × 4`);

      // The add-on survives a move.
      const moved = await owner.post(`/bookings/${both.id}/reschedule`, day('2027-03-02'));
      expect(moved.body.data.items[0].rentalCharges).toBe('950.00');
    });

    it('prices from the customer’s own group, not from anything the request says', async () => {
      const { owner, main } = await business('Group Rentals');
      const car = await product(owner, 'SERIALIZED');
      await asset(owner, car.id, main.id);
      await asset(owner, car.id, main.id);
      await created(owner, '/pricing-rules', {
        name: 'VIP',
        type: 'CUSTOMER',
        adjustmentPercent: '-10',
        conditions: { customerTag: 'VIP' },
      });
      const vip = await newCustomer(owner, { groupTag: 'VIP' });
      const plain = await newCustomer(owner);
      const body = { branchId: main.id, ...day('2027-03-01'), items: [{ productId: car.id }] };
      expect((await booked(owner, { ...body, customerId: vip.id })).totalAmount).toBe('720.00');
      const sneaky = await booked(owner, { ...body, customerId: plain.id, customerTag: 'VIP' });
      expect(sneaky.totalAmount).toBe('800.00');
    });

    it('counts a discount code when a booking is confirmed, and never past its limit', async () => {
      const { owner, main, customer } = await business('Code Rentals');
      const car = await product(owner, 'SERIALIZED');
      for (let i = 0; i < 4; i += 1) await asset(owner, car.id, main.id);
      const code = await created<DiscountCodeInfo>(owner, '/discount-codes', {
        code: 'ONCE',
        type: 'PERCENT',
        value: '25',
        maxUses: 1,
      });
      const used = async () =>
        (await t.platform.discount.findUniqueOrThrow({ where: { id: code.id } })).usedCount;
      const body = {
        customerId: customer.id,
        branchId: main.id,
        ...day('2027-03-01'),
        discountCode: 'once',
        items: [{ productId: car.id }],
      };
      const unknown = await book(owner, { ...body, discountCode: 'NOPE' });
      expect(detailsOf(unknown).discountCode).toBe('This code is not valid.');

      // Two pending bookings are both priced with the code: neither has used it yet.
      const first = await booked(owner, body);
      const second = await booked(owner, body);
      expect(first).toMatchObject({ discountCode: 'ONCE', totalAmount: '600.00' });
      expect(await used()).toBe(0);

      await owner.post(`/bookings/${first.id}/confirm`, {}).then((r) => expect(r.status).toBe(200));
      expect(await used()).toBe(1);
      const over = await owner.post(`/bookings/${second.id}/confirm`, {});
      expect(over.status).toBe(409);
      expect(over.body.error.message).toMatch(/used up by other bookings/);
      expect((await getBooking(owner, second.id)).status).toBe('PENDING');
      expect(await used()).toBe(1);

      const third = await book(owner, body);
      expect(detailsOf(third).discountCode).toBe('This code has been fully used.');

      // The booking that holds the code keeps it when it is moved.
      const moved = await owner.post(`/bookings/${first.id}/reschedule`, day('2027-03-05'));
      expect(moved.body.data).toMatchObject({ discountCode: 'ONCE', totalAmount: '600.00' });
      expect(await used()).toBe(1);
    });
  });

  // -------------------------------------------------------------------------
  describe('repeating bookings', () => {
    it('books a weekly series in one go, or none of it', async () => {
      const { owner, main, customer } = await business('Series Rentals');
      const hall = await product(owner, 'RESOURCE', '300', '3000');
      await court(owner, hall.id, main.id, 'Hall A');
      const weekly = {
        customerId: customer.id,
        branchId: main.id,
        startsAt: at('2027-03-01', '18:00'),
        endsAt: at('2027-03-01', '20:00'),
        status: 'CONFIRMED',
        items: [{ productId: hall.id }],
        repeat: { every: 'WEEK', count: 3 },
      };
      const first = await booked(owner, weekly);
      expect(first.recurrenceId).not.toBeNull();
      expect(first.series.map((other) => other.startsAt)).toEqual([
        iso('2027-03-08', '18:00'),
        iso('2027-03-15', '18:00'),
      ]);
      const all = (
        await owner
          .get('/bookings')
          .query({ from: at('2027-03-01'), to: at('2027-04-01') })
          .expect(200)
      ).body.data as BookingSummary[];
      expect(all.map((b) => b.startsAt)).toEqual([
        iso('2027-03-01', '18:00'),
        iso('2027-03-08', '18:00'),
        iso('2027-03-15', '18:00'),
      ]);
      expect(new Set(all.map((b) => b.recurrenceId)).size).toBe(1);

      // A daily series that runs into the second weekly booking is refused whole.
      const daily = await book(owner, {
        ...weekly,
        startsAt: at('2027-03-06', '18:00'),
        endsAt: at('2027-03-06', '19:00'),
        repeat: { every: 'DAY', count: 4 },
      });
      expect(daily.status).toBe(409);
      expect(daily.body.error.message).toMatch(/^Booking 3 of 4, on Mar 8, 2027/);
      const still = (await owner.get('/bookings').expect(200)).body.meta.pagination.total;
      expect(still).toBe(3);
      const window = (
        await owner
          .get('/bookings')
          .query({ from: at('2027-03-06'), to: at('2027-03-08') })
          .expect(200)
      ).body.data;
      expect(window).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  describe('limits and boundaries', () => {
    it('enforces the plan’s monthly booking limit, counting a series in full', async () => {
      const { owner, tenantId, main, customer } = await business('Limited Rentals');
      const car = await product(owner, 'SERIALIZED');
      for (let i = 0; i < 4; i += 1) await asset(owner, car.id, main.id);
      const subscription = await t.platform.subscription.findUniqueOrThrow({
        where: { tenantId },
        include: { plan: true },
      });
      const { id: _id, createdAt: _c, updatedAt: _u, ...plan } = subscription.plan;
      const limited = await t.platform.subscriptionPlan.create({
        data: {
          ...plan,
          features: plan.features as string[],
          key: `LIMITED_${Date.now().toString(36).toUpperCase()}`,
          name: 'Limited',
          isPublic: false,
          maxBookingsPerMonth: 2,
          maxBusinessTypes: null,
        },
      });
      await t.platform.subscription.update({ where: { tenantId }, data: { planId: limited.id } });

      const body = {
        customerId: customer.id,
        branchId: main.id,
        ...day('2027-03-01'),
        items: [{ productId: car.id }],
      };
      await booked(owner, body);
      const series = await book(owner, { ...body, repeat: { every: 'DAY', count: 2 } });
      expect(series.status).toBe(409);
      expect(series.body.error.code).toBe('PLAN_LIMIT_REACHED');
      await booked(owner, body);
      const third = await book(owner, body);
      expect(third.status).toBe(409);
      expect(third.body.error.message).toMatch(/allows 2 bookings a month/);
      const billing = (await owner.get('/billing').expect(200)).body.data;
      expect(billing.usage.bookingsThisMonth).toBe(2);

      // Leave no test plan behind.
      await t.platform.subscription.update({
        where: { tenantId },
        data: { planId: subscription.planId },
      });
      await t.platform.subscriptionPlan.delete({ where: { id: limited.id } });
    });

    it('keeps a member to the bookings and units of their branches', async () => {
      const { owner, main, north, customer } = await business('Branch Booking Rentals');
      const car = await product(owner, 'SERIALIZED');
      const mainCar = await asset(owner, car.id, main.id);
      const northCar = await asset(owner, car.id, north.id);
      const manager = await inviteAndAccept(t, owner, 'BRANCH_MANAGER');
      await owner
        .put(`/members/${manager.membershipId}/branches`, { branchIds: [main.id] })
        .expect(200);
      await manager.browser.me();
      const body = {
        customerId: customer.id,
        ...day('2027-03-01'),
        items: [{ productId: car.id }],
      };

      const northBooking = await booked(owner, { ...body, branchId: north.id });
      const mainBooking = await booked(manager.browser, { ...body, branchId: main.id });

      const elsewhere = await book(manager.browser, { ...body, branchId: north.id });
      expect(detailsOf(elsewhere)).toHaveProperty('branchId');
      await manager.browser.get(`/bookings/${northBooking.id}`).expect(404);
      expect((await manager.browser.post(`/bookings/${northBooking.id}/cancel`, {})).status).toBe(
        404,
      );
      const visible = (await manager.browser.get('/bookings').expect(200)).body.data;
      expect(visible.map((b: BookingSummary) => b.id)).toEqual([mainBooking.id]);
      const check = await manager.browser
        .get('/availability')
        .query({ productId: car.id, branchId: north.id, ...day('2027-03-01') });
      expect(check.status).toBe(422);
      const block = (assetId: string) =>
        manager.browser.post('/availability/blocks', {
          assetId,
          startsAt: at('2027-04-01'),
          endsAt: at('2027-04-02'),
          reason: 'Service',
        });
      expect(detailsOf(await block(northCar))).toHaveProperty('assetId');
      expect((await block(mainCar)).status).toBe(201);

      // An asset with a booking ahead of it cannot be retired or moved away.
      const retire = await owner.post(`/assets/${mainCar}/retire`, { reason: 'Sold the car' });
      expect(retire.status).toBe(409);
      expect(retire.body.error.message).toMatch(/1 current or upcoming booking/);
    });

    it('never lets one business see or use another’s customers and bookings', async () => {
      const a = await business('Tenant A Bookings');
      const b = await business('Tenant B Bookings');
      const car = await product(a.owner, 'SERIALIZED');
      const assetId = await asset(a.owner, car.id, a.main.id);
      const booking = await booked(a.owner, {
        customerId: a.customer.id,
        branchId: a.main.id,
        ...day('2027-03-01'),
        items: [{ productId: car.id }],
      });

      await b.owner.get(`/bookings/${booking.id}`).expect(404);
      await b.owner.get(`/customers/${a.customer.id}`).expect(404);
      expect((await b.owner.post(`/bookings/${booking.id}/cancel`, {})).status).toBe(404);
      expect((await b.owner.get('/bookings').expect(200)).body.data).toEqual([]);
      expect(
        (await b.owner.get('/customers').expect(200)).body.data.map((c: CustomerInfo) => c.id),
      ).toEqual([b.customer.id]);

      const bCar = await product(b.owner, 'SERIALIZED');
      await asset(b.owner, bCar.id, b.main.id);
      const base = { branchId: b.main.id, ...day('2027-03-01') };
      const foreignCustomer = await book(b.owner, {
        ...base,
        customerId: a.customer.id,
        items: [{ productId: bCar.id }],
      });
      expect(detailsOf(foreignCustomer)).toHaveProperty('customerId');
      const foreignProduct = await book(b.owner, {
        ...base,
        customerId: b.customer.id,
        items: [{ productId: car.id }],
      });
      expect(detailsOf(foreignProduct)).toHaveProperty('items.0.productId');
      const foreignUnit = await book(b.owner, {
        ...base,
        customerId: b.customer.id,
        items: [{ productId: bCar.id, unitIds: [assetId] }],
      });
      expect(detailsOf(foreignUnit)).toHaveProperty('items.0.unitIds');
      const foreignBlock = await b.owner.post('/availability/blocks', {
        assetId,
        startsAt: at('2027-04-01'),
        endsAt: at('2027-04-02'),
        reason: 'Not mine',
      });
      expect(detailsOf(foreignBlock)).toHaveProperty('assetId');

      // Row-level security holds on its own, whatever the query asks for.
      const seen = await t.appDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${b.tenantId}, true)`;
        return {
          customers: await tx.customer.count({ where: { tenantId: a.tenantId } }),
          bookings: await tx.booking.count({ where: { tenantId: a.tenantId } }),
          items: await tx.bookingItem.count({ where: { tenantId: a.tenantId } }),
          allocations: await tx.bookingAllocation.count({ where: { tenantId: a.tenantId } }),
          history: await tx.bookingStatusHistory.count({ where: { tenantId: a.tenantId } }),
        };
      });
      expect(seen).toEqual({ customers: 0, bookings: 0, items: 0, allocations: 0, history: 0 });
    });
  });

  // -------------------------------------------------------------------------
  describe('the inventory dashboard', () => {
    it('counts units by state, values them, and follows what joined and left', async () => {
      const { owner, tenantId, main, north, customer } = await business('Dashboard Rentals');
      const camera = await product(owner, 'SERIALIZED');
      const chair = await product(owner, 'QUANTITY');
      const hall = await product(owner, 'RESOURCE');
      await t.platform.rentalProduct.update({
        where: { id: camera.id },
        data: { replacementValue: '1000.00' },
      });
      await t.platform.rentalProduct.update({
        where: { id: chair.id },
        data: { replacementValue: '10.50' },
      });

      await asset(owner, camera.id, main.id);
      const broken = await created<{ id: string; assetTag: string }>(owner, '/assets', {
        productId: camera.id,
        branchId: main.id,
        assetTag: unique('TAG').toUpperCase(),
        // Its own value wins over the product's.
        replacementValue: '1500.00',
      });
      expect(
        (await owner.post(`/assets/${broken.id}/status`, { status: 'DAMAGED', reason: 'Dropped' }))
          .status,
      ).toBe(200);
      const gone = await asset(owner, camera.id, north.id);
      expect((await owner.post(`/assets/${gone}/retire`, { reason: 'Sold' })).status).toBe(200);
      await asset(owner, camera.id, north.id);

      const key = { productId: chair.id, branchId: main.id };
      expect((await owner.post('/inventory/receive', { ...key, quantity: 40 })).status).toBe(200);
      expect(
        (await owner.post('/inventory/write-off', { ...key, quantity: 4, reason: 'Broken' }))
          .status,
      ).toBe(200);
      expect(
        (
          await owner.post('/inventory/availability', {
            ...key,
            quantity: 6,
            available: false,
            reason: 'Wash',
          })
        ).status,
      ).toBe(200);
      await court(owner, hall.id, main.id, 'Hall');

      // One camera at North and five chairs at Main are booked; then the
      // bookings' hold is moved to span this moment, as if they were today's.
      const cameraBooking = await booked(owner, {
        customerId: customer.id,
        branchId: north.id,
        ...day('2027-06-01'),
        items: [{ productId: camera.id }],
      });
      expect((await owner.post(`/bookings/${cameraBooking.id}/confirm`, {})).status).toBe(200);
      await booked(owner, {
        customerId: customer.id,
        branchId: main.id,
        ...day('2027-06-01'),
        items: [{ productId: chair.id, quantity: 5 }],
      });
      // Over already: it holds nothing now.
      const past = await booked(owner, {
        customerId: customer.id,
        branchId: main.id,
        ...day('2027-06-02'),
        items: [{ productId: chair.id, quantity: 9 }],
      });
      const hour = 3_600_000;
      await t.platform.bookingAllocation.updateMany({
        where: { tenantId, item: { bookingId: { not: past.id } } },
        data: { startsAt: new Date(Date.now() - hour), endsAt: new Date(Date.now() + hour) },
      });
      await t.platform.bookingAllocation.updateMany({
        where: { tenantId, item: { bookingId: past.id } },
        data: {
          startsAt: new Date(Date.now() - 3 * hour),
          endsAt: new Date(Date.now() - 2 * hour),
        },
      });

      const board: InventoryDashboard = (await owner.get('/inventory/dashboard').expect(200)).body
        .data;
      // 3 cameras (the retired one is left out) + 36 chairs + 1 hall.
      expect(board.totals).toMatchObject({
        products: 3,
        branches: 2,
        units: 40,
        outOfService: 7,
        inUse: 6,
        available: 27,
        // 1000 + 1500 + 1000 + 36 × 10.50; the hall has no value.
        value: '3878.00',
        unvalued: 1,
      });
      expect(board.currency).toBe('PHP');
      expect(
        board.byBranch.map((b) => [b.name, b.units, b.inUse, b.outOfService, b.available]),
      ).toEqual([
        [main.name, 39, 5, 7, 27],
        ['North branch', 1, 1, 0, 0],
      ]);
      expect(board.byCategory.map((c) => c.units)).toEqual([36, 3, 1]);
      // Four cameras registered and 40 chairs received; one retired and four written off.
      expect(board.movement).toHaveLength(12);
      expect(board.movement.at(-1)).toMatchObject({ added: 44, removed: 5 });
      expect(board.movement.slice(0, -1).every((m) => m.added === 0 && m.removed === 0)).toBe(true);
      expect(
        (await owner.get('/inventory/dashboard?months=3').expect(200)).body.data.movement,
      ).toHaveLength(3);
      expect((await owner.get('/inventory/dashboard?months=5')).status).toBe(422);

      // The cameras: one free of three. The chairs: 25 of 36, which is not short.
      expect(board.lowAvailability.total).toBe(1);
      expect(board.lowAvailability.items.map((p) => [p.name, p.available, p.units])).toEqual([
        [camera.name, 1, 3],
      ]);
      expect(board.outOfService.map((u) => [u.kind, u.label, u.status, u.branchName])).toEqual([
        ['ASSET', broken.assetTag, 'DAMAGED', main.name],
      ]);
      expect(board.recentMovements).toHaveLength(5);
      // Only the confirmed booking counts as demand.
      expect(board.topProducts).toEqual([
        { id: camera.id, name: camera.name, booked: 1, units: 3 },
      ]);

      // Someone restricted to one branch sees that branch only.
      const { browser: manager, membershipId } = await inviteAndAccept(
        t,
        owner,
        'INVENTORY_MANAGER',
      );
      await owner.put(`/members/${membershipId}/branches`, { branchIds: [north.id] }).expect(200);
      await manager.me();
      const theirs: InventoryDashboard = (await manager.get('/inventory/dashboard').expect(200))
        .body.data;
      expect(theirs.totals).toMatchObject({
        branches: 1,
        units: 1,
        inUse: 1,
        available: 0,
        outOfService: 0,
        value: '1000.00',
      });
      expect(theirs.byBranch.map((b) => b.name)).toEqual(['North branch']);
      expect(theirs.outOfService).toEqual([]);
      expect(theirs.recentMovements.every((m) => m.branch.id === north.id)).toBe(true);
      expect(theirs.movement.at(-1)).toMatchObject({ added: 2, removed: 1 });
      // Demand from their branch's bookings, against the units they can see.
      expect(theirs.topProducts).toEqual([
        { id: camera.id, name: camera.name, booked: 1, units: 1 },
      ]);

      // Another business sees none of it.
      const other = new Browser(t);
      await other.register('Dashboard Elsewhere');
      const empty: InventoryDashboard = (await other.get('/inventory/dashboard').expect(200)).body
        .data;
      expect(empty.totals).toMatchObject({ units: 0, inUse: 0, value: '0.00' });
      expect(empty.recentMovements).toEqual([]);
      expect(empty.topProducts).toEqual([]);

      // It needs the inventory permission.
      const accountant = (await inviteAndAccept(t, owner, 'ACCOUNTANT')).browser;
      expect((await accountant.get('/inventory/dashboard')).status).toBe(403);
    });
  });

  describe('simultaneous requests', () => {
    const PARALLEL = 8;
    const statuses = (responses: { status: number }[]) =>
      responses.map((response) => response.status).sort((x, y) => x - y);

    it('gives the only item to exactly one of many simultaneous bookings', async () => {
      const { owner, tenantId, main, customer } = await business('Race Car Rentals');
      const car = await product(owner, 'SERIALIZED');
      const assetId = await asset(owner, car.id, main.id);
      const body = {
        customerId: customer.id,
        branchId: main.id,
        ...day('2027-03-01'),
        items: [{ productId: car.id }],
      };
      const responses = await Promise.all(
        Array.from({ length: PARALLEL }, () => book(owner, body)),
      );
      expect(statuses(responses)).toEqual([201, ...Array(PARALLEL - 1).fill(409)]);
      for (const response of responses.filter((r) => r.status === 409)) {
        expect(response.body.error.code).toBe('NOT_AVAILABLE');
      }
      const active = await t.platform.bookingAllocation.count({
        where: { tenantId, assetId, active: true },
      });
      expect(active).toBe(1);
      // No failed attempt left a booking behind.
      expect(await t.platform.booking.count({ where: { tenantId } })).toBe(1);
    });

    it('stays correct and responsive under a burst of 200 booking requests', async () => {
      const { owner, tenantId, main, customer } = await business('Load Car Rentals');
      const car = await product(owner, 'SERIALIZED');
      const CARS = 5;
      const DAYS = 10;
      for (let index = 0; index < CARS; index += 1) await asset(owner, car.id, main.id);
      // Four requests for every car-day there is: at most a quarter can succeed.
      const requests = Array.from({ length: CARS * DAYS * 4 }, (_, index) => ({
        customerId: customer.id,
        branchId: main.id,
        ...day(`2027-06-${String((index % DAYS) + 1).padStart(2, '0')}`),
        items: [{ productId: car.id }],
      }));
      const timings: number[] = [];
      const responses: { status: number }[] = [];
      const WAVE = 25;
      const started = Date.now();
      for (let offset = 0; offset < requests.length; offset += WAVE) {
        // One person is limited to 60 new bookings a minute; this measures the engine.
        await t.resetRateLimits();
        const wave = await Promise.all(
          requests.slice(offset, offset + WAVE).map(async (body) => {
            const begun = Date.now();
            const response = await book(owner, body);
            timings.push(Date.now() - begun);
            return response;
          }),
        );
        responses.push(...wave);
      }
      const elapsed = Date.now() - started;
      timings.sort((x, y) => x - y);
      const p = (q: number) =>
        timings[Math.min(timings.length - 1, Math.floor(timings.length * q))]!;
      process.stdout.write(
        `[load] ${requests.length} bookings in ${elapsed} ms ` +
          `(${Math.round((requests.length * 1000) / elapsed)}/s), ` +
          `p50 ${p(0.5)} ms, p95 ${p(0.95)} ms, max ${timings.at(-1)} ms\n`,
      );

      // Every answer is a booking, a clean refusal, or "busy, try again" when
      // no database connection came free in time. Never a server error.
      const counts = new Map<number, number>();
      for (const { status } of responses) counts.set(status, (counts.get(status) ?? 0) + 1);
      expect([...counts.keys()].filter((status) => ![201, 409, 503].includes(status))).toEqual([]);
      // Those told to try again do so, one at a time, as a client would.
      for (const [index, response] of responses.entries()) {
        if (response.status !== 503) continue;
        const retried = await book(owner, requests[index]!);
        expect([201, 409]).toContain(retried.status);
      }
      // Exactly one active allocation per car per day, and no orphan bookings.
      const perSlot = await t.platform.bookingAllocation.groupBy({
        by: ['assetId', 'startsAt'],
        where: { tenantId, active: true },
        _count: true,
      });
      expect(perSlot).toHaveLength(CARS * DAYS);
      expect(perSlot.every((slot) => slot._count === 1)).toBe(true);
      expect(await t.platform.booking.count({ where: { tenantId } })).toBe(CARS * DAYS);
    }, 240_000);

    it('gives a court slot to exactly one of many simultaneous bookings', async () => {
      const { owner, tenantId, main, customer } = await business('Race Court Rentals');
      const badminton = await product(owner, 'RESOURCE', '200', '2000');
      const resourceId = await court(owner, badminton.id, main.id, 'Court 1');
      const body = {
        customerId: customer.id,
        branchId: main.id,
        startsAt: at('2027-03-01', '18:00'),
        endsAt: at('2027-03-01', '19:00'),
        status: 'CONFIRMED',
        items: [{ productId: badminton.id }],
      };
      const responses = await Promise.all(
        Array.from({ length: PARALLEL }, () => book(owner, body)),
      );
      expect(statuses(responses)).toEqual([201, ...Array(PARALLEL - 1).fill(409)]);
      expect(
        await t.platform.bookingAllocation.count({ where: { tenantId, resourceId, active: true } }),
      ).toBe(1);
    });

    it('never hands out more counted stock than there is', async () => {
      const { owner, tenantId, main, customer } = await business('Race Chair Rentals');
      const chair = await product(owner, 'QUANTITY', '5', '10');
      await owner.post('/inventory/receive', {
        productId: chair.id,
        branchId: main.id,
        quantity: 5,
      });
      const body = {
        customerId: customer.id,
        branchId: main.id,
        ...day('2027-03-01'),
        items: [{ productId: chair.id, quantity: 2 }],
      };
      // Five units, eight requests for two each: two fit, the third would need a sixth unit.
      const responses = await Promise.all(
        Array.from({ length: PARALLEL }, () => book(owner, body)),
      );
      expect(statuses(responses)).toEqual([201, 201, ...Array(PARALLEL - 2).fill(409)]);
      const held = await t.platform.bookingAllocation.aggregate({
        where: { tenantId, active: true, kind: 'QUANTITY' },
        _sum: { quantity: true },
      });
      expect(held._sum.quantity).toBe(4);
      // The last unit can still be booked, and then nothing more.
      await booked(owner, { ...body, items: [{ productId: chair.id, quantity: 1 }] });
      expect(
        (await book(owner, { ...body, items: [{ productId: chair.id, quantity: 1 }] })).status,
      ).toBe(409);
    });

    it('gives the last use of a discount code to one of two simultaneous confirmations', async () => {
      const { owner, main, customer } = await business('Race Code Rentals');
      const car = await product(owner, 'SERIALIZED');
      await asset(owner, car.id, main.id);
      await asset(owner, car.id, main.id);
      const code = await created<DiscountCodeInfo>(owner, '/discount-codes', {
        code: 'LAST',
        type: 'FIXED',
        value: '100',
        maxUses: 1,
      });
      const body = {
        customerId: customer.id,
        branchId: main.id,
        ...day('2027-03-01'),
        discountCode: 'LAST',
        items: [{ productId: car.id }],
      };
      const [one, two] = [await booked(owner, body), await booked(owner, body)];
      const responses = await Promise.all(
        [one, two].map((booking) => owner.post(`/bookings/${booking.id}/confirm`, {})),
      );
      expect(statuses(responses)).toEqual([200, 409]);
      const row = await t.platform.discount.findUniqueOrThrow({ where: { id: code.id } });
      expect(row.usedCount).toBe(1);
    });

    it('is protected by the database itself, even if application checks were skipped', async () => {
      const { owner, tenantId, main, customer } = await business('Constraint Rentals');
      const car = await product(owner, 'SERIALIZED');
      const assetId = await asset(owner, car.id, main.id);
      const booking = await booked(owner, {
        customerId: customer.id,
        branchId: main.id,
        ...day('2027-03-01'),
        items: [{ productId: car.id }],
      });
      const itemId = booking.items[0]!.id;
      const insert = (startsAt: string, endsAt: string, active = true) =>
        t.platform.bookingAllocation.create({
          data: {
            tenantId,
            bookingItemId: itemId,
            kind: 'ASSET',
            assetId,
            startsAt: new Date(startsAt),
            endsAt: new Date(endsAt),
            active,
          },
        });
      // Overlapping and active: refused by the exclusion constraint.
      await expect(insert(at('2027-03-01', '12:00'), at('2027-03-01', '13:00'))).rejects.toThrow(
        /booking_allocations_no_asset_overlap|23P01|exclusion/i,
      );
      // Released allocations and back-to-back times do not conflict.
      await insert(at('2027-03-01', '12:00'), at('2027-03-01', '13:00'), false);
      await insert(at('2027-03-01', '17:00'), at('2027-03-01', '18:00'));
      // A row must name exactly the target its kind says.
      await expect(
        t.platform.bookingAllocation.create({
          data: {
            tenantId,
            bookingItemId: itemId,
            kind: 'RESOURCE',
            assetId,
            startsAt: new Date(at('2027-05-01')),
            endsAt: new Date(at('2027-05-02')),
          },
        }),
      ).rejects.toThrow(/booking_allocations_target_check|check constraint/i);
    });
  });
});
