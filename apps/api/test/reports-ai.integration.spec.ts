import { randomUUID } from 'node:crypto';
import type {
  AiChatReply,
  AiConversationDetail,
  AiConversationSummary,
  AiMessageInfo,
  AiRecommendationInfo,
  AiStatus,
  AnalyticsReport,
  BookingDetail,
  BookingsReport,
  BranchInfo,
  BusinessProfile,
  CategoryDetail,
  CustomerInfo,
  CustomersReport,
  DashboardMetrics,
  FinanceSummary,
  FinancialReport,
  InventoryReport,
  ProductDetail,
  RentalDetail,
  RentalsReport,
} from '@rentflow/types';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Browser, bootTestApp, inviteAndAccept, type TestApp } from './harness.js';

let sequence = 0;
const unique = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(sequence += 1)}`;
const at = (date: string, time = '09:00') => `${date}T${time}:00+08:00`;
const manilaDate = (instant: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(instant);
const TODAY = manilaDate(new Date());
const NOW = `from=${TODAY}&to=${TODAY}`;
/** Yesterday and today: the hand-over is put five hours back, which may be before midnight. */
const RECENT = `from=${manilaDate(new Date(Date.now() - 86_400_000))}&to=${TODAY}`;
const MARCH = 'from=2027-03-01&to=2027-03-31';

interface Reply<T> {
  status: number;
  body: { data: T; error?: { code: string; message: string } };
}

describe('Reports and the assistant', () => {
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

  async function ok<T>(response: Promise<Reply<T>> | PromiseLike<Reply<T>>, status = 200) {
    const settled = await response;
    expect(settled.status, JSON.stringify(settled.body)).toBe(status);
    return settled.body.data;
  }
  const created = <T>(browser: Browser, path: string, body: object) =>
    ok<T>(browser.post(path, body), 201);
  const read = <T>(browser: Browser, path: string) => ok<T>(browser.get(path));
  const codeOf = (response: Reply<unknown>) => response.body.error?.code;
  const ask = async (browser: Browser, message: string, conversationId?: string) =>
    ok<AiChatReply>(
      browser.post('/ai/chat', { message, ...(conversationId ? { conversationId } : {}) }),
    );
  const refresh = (browser: Browser) =>
    ok<AiRecommendationInfo[]>(browser.post('/ai/recommendations/refresh', {}));

  async function usePlan(tenantId: string, key: string) {
    const plan = await t.platform.subscriptionPlan.findFirstOrThrow({ where: { key } });
    await t.platform.subscription.update({
      where: { tenantId },
      data: { planId: plan.id, extraBranches: 5 },
    });
  }

  /** A business with two branches and four cars, three of them at the main branch. */
  async function business(name: string, plan = 'PROFESSIONAL') {
    const owner = new Browser(t);
    await owner.register(name);
    const tenantId = owner.context!.tenant!.id;
    await usePlan(tenantId, plan);
    await created(owner, '/branches', { code: 'NORTH', name: 'North branch' });
    const branches = await read<BranchInfo[]>(owner, '/branches');
    const main = branches.find((branch) => branch.isDefault)!;
    const north = branches.find((branch) => branch.code === 'NORTH')!;
    const profile = await read<BusinessProfile>(owner, '/business');
    await owner
      .put('/business', {
        ...profile,
        taxRate: '0',
        taxInclusive: false,
        handoverPayment: 'NONE',
        cancellationPolicy: 'Free up to 48 hours before the start.',
      })
      .expect(200);
    await owner
      .put('/rental-rules', { values: { depositType: 'FIXED', depositValue: '500' } })
      .expect(200);
    const customer = await created<CustomerInfo>(owner, '/customers', {
      firstName: 'Carla',
      lastName: unique('Customer'),
      phone: '09171234567',
    });
    const category = await created<CategoryDetail>(owner, '/categories', {
      name: unique('Cars'),
      inventoryModel: 'SERIALIZED',
    });
    const carName = `Sedan ${unique('Z')}`;
    const car = await created<ProductDetail>(owner, '/products', {
      categoryId: category.id,
      name: carName,
      inventoryModel: 'SERIALIZED',
    });
    await owner.patch(`/products/${car.id}/status`, { status: 'ACTIVE' }).expect(200);
    await owner
      .put(`/products/${car.id}/rates`, { rates: [{ unit: 'DAY', amount: '1000' }] })
      .expect(200);
    for (const branch of [main, main, main, north]) {
      await created(owner, '/assets', {
        productId: car.id,
        branchId: branch.id,
        assetTag: unique('TAG').toUpperCase(),
      });
    }
    const book = (branchId = main.id) =>
      created<BookingDetail>(owner, '/bookings', {
        customerId: customer.id,
        branchId,
        startsAt: at('2027-03-01'),
        endsAt: at('2027-03-03'),
        items: [{ productId: car.id }],
      });
    const confirm = (booking: BookingDetail) =>
      ok<BookingDetail>(owner.post(`/bookings/${booking.id}/confirm`, {}));
    return { owner, tenantId, main, north, customer, category, car, carName, book, confirm };
  }

  /**
   * That business with five bookings for 1 to 3 March 2027, each worth 2,000.00
   * plus a 500.00 deposit:
   *   out          main    paid in full and handed over, now three hours overdue
   *   confirmed    main
   *   pending      main
   *   cancelled    north   "Customer changed plans"
   *   northBooking north   confirmed
   */
  async function withBookings(name: string) {
    const b = await business(name);
    const { owner } = b;
    const out = await b.confirm(await b.book());
    const confirmed = await b.confirm(await b.book());
    const pending = await b.book();
    const cancelled = await b.book(b.north.id);
    await ok(owner.post(`/bookings/${cancelled.id}/cancel`, { reason: 'Customer changed plans' }));
    const northBooking = await b.confirm(await b.book(b.north.id));
    await ok(
      owner.post(
        '/payments',
        { bookingId: out.id, method: 'CASH', amount: '2500' },
        { 'Idempotency-Key': randomUUID() },
      ),
      201,
    );
    const rental = await created<RentalDetail>(owner, '/rentals', {
      bookingId: out.id,
      withoutContract: true,
    });
    await t.platform.rental.update({
      where: { id: rental.id },
      data: {
        checkedOutAt: new Date(Date.now() - 5 * 3_600_000),
        dueAt: new Date(Date.now() - 3 * 3_600_000 - 60_000),
      },
    });
    return { ...b, out, confirmed, pending, cancelled, northBooking, rental };
  }

  // -------------------------------------------------------------------------
  describe('reports', () => {
    it('counts every figure from the rows that are there', async () => {
      const b = await withBookings('Counting Rentals');
      const { owner } = b;

      const dashboard = await read<DashboardMetrics>(owner, '/reports/dashboard/metrics');
      expect(dashboard.bookings).toEqual({
        thisMonth: 5,
        pending: 1,
        upcoming: 2,
        startingToday: 0,
      });
      expect(dashboard.rentals).toMatchObject({ active: 1, overdue: 1 });
      expect(dashboard.customers).toEqual({ total: 1, newThisMonth: 1 });
      expect(dashboard.inventory).toEqual({
        units: 4,
        inUse: 1,
        outOfService: 0,
        utilizationPercent: '25.0',
      });
      expect(dashboard.maintenance).toEqual({ openWorkOrders: 0, overdue: 0 });
      expect(dashboard.branches!.map((row) => [row.name, row.bookingsThisMonth])).toEqual([
        [b.main.name, 3],
        ['North branch', 2],
      ]);

      // The money on the dashboard and in the report is the finance summary's own.
      const month = `from=${TODAY.slice(0, 8)}01&to=${TODAY}`;
      const summary = await read<FinanceSummary>(owner, `/finance/summary?${month}`);
      expect(summary.collections.total).toBe('2500.00');
      expect(dashboard.money).toEqual({
        revenueThisMonth: summary.revenue.total,
        collectedToday: '2500.00',
        pendingPayments: summary.outstanding.total,
        depositsHeld: '500.00',
      });
      const financial = await read<FinancialReport>(owner, `/reports/financial?${month}`);
      expect(financial.summary).toEqual(summary);
      expect(financial.byBranch.map((row) => [row.name, row.collections])).toEqual([
        [b.main.name, '2500.00'],
        ['North branch', '0.00'],
      ]);
      expect(financial.byBranch[0]!.revenue).toBe(summary.revenue.total);
      expect(financial.discounts).toEqual({ count: 0, value: '0.00' });
      expect(financial.penalties.total).toBe('0.00');

      const bookings = await read<BookingsReport>(owner, `/reports/bookings?${NOW}`);
      expect(bookings).toMatchObject({
        created: 5,
        confirmed: 3,
        conversionPercent: '60.0',
        bookedValue: '6000.00',
        averageValue: '2000.00',
        byDay: [{ date: TODAY, count: 5, value: '6000.00' }],
        byChannel: [{ channel: 'STAFF', count: 5, value: '6000.00' }],
        byCategory: [{ id: b.category.id, count: 3, value: '6000.00' }],
        byRentalType: [{ inventoryModel: 'SERIALIZED', count: 3, value: '6000.00' }],
        cancellations: { count: 1, reasons: [{ reason: 'Customer changed plans', count: 1 }] },
      });
      expect(Object.fromEntries(bookings.byStatus.map((row) => [row.status, row.count]))).toEqual({
        CANCELLED: 1,
        CHECKED_OUT: 1,
        CONFIRMED: 2,
        PENDING: 1,
      });

      const rentals = await read<RentalsReport>(owner, `/reports/rentals?${RECENT}`);
      expect(rentals).toMatchObject({ handedOver: 1, returned: 0, returnedLate: 0, extensions: 0 });
      expect(rentals.overdueNow).toEqual([
        expect.objectContaining({
          rentalId: b.rental.id,
          reference: b.out.reference,
          branchName: b.main.name,
          hoursLate: 3,
        }),
      ]);

      // Three bookings went ahead, two days each, over four cars and the 31 days of March.
      // The car handed over early is held from the hand-over on, so it counts from the first
      // moment of March rather than from nine that morning: 48 + 48 + 57 hours.
      const inventory = await read<InventoryReport>(owner, `/reports/inventory?${MARCH}`);
      expect(inventory.assets).toEqual([{ status: 'AVAILABLE', count: 4 }]);
      expect(inventory.utilization).toEqual([
        expect.objectContaining({
          productId: b.car.id,
          units: 4,
          bookings: 3,
          bookedHours: '153.0',
          availableHours: '2976.0',
          utilizationPercent: '5.1',
          bookedValue: '6000.00',
        }),
      ]);

      const customers = await read<CustomersReport>(owner, `/reports/customers?${NOW}`);
      expect(customers).toMatchObject({
        total: 1,
        newCustomers: 1,
        active: 1,
        returning: 0,
        retentionPercent: '0.0',
        top: [{ id: b.customer.id, count: 3, value: '6000.00' }],
      });

      const analytics = await read<AnalyticsReport>(owner, `/reports/analytics?${MARCH}`);
      expect(analytics.mostRented[0]).toMatchObject({ productId: b.car.id, bookings: 3 });
      // 1 March 2027 is a Monday, and these start at nine in the morning.
      expect(analytics.peakWeekdays).toEqual([{ weekday: 0, bookings: 3 }]);
      expect(analytics.peakHours).toEqual([{ hour: 9, bookings: 3 }]);
      expect(analytics.demandByWeek).toEqual([
        { weekStart: '2027-03-01', count: 3, value: '6000.00' },
      ]);
    });

    it('narrows to a branch, a category and a rental type, and refuses a bad period', async () => {
      const b = await withBookings('Filtered Rentals');
      const { owner } = b;
      const count = async (filter: string) =>
        (await read<BookingsReport>(owner, `/reports/bookings?${NOW}&${filter}`)).created;
      expect(await count(`branchId=${b.north.id}`)).toBe(2);
      expect(await count(`branchId=${b.main.id}`)).toBe(3);
      expect(await count(`categoryId=${b.category.id}`)).toBe(5);
      expect(await count(`categoryId=${randomUUID()}`)).toBe(0);
      expect(await count('inventoryModel=SERIALIZED')).toBe(5);
      expect(await count('inventoryModel=RESOURCE')).toBe(0);

      const north = await read<InventoryReport>(
        owner,
        `/reports/inventory?${MARCH}&branchId=${b.north.id}`,
      );
      expect(north.utilization[0]).toMatchObject({ units: 1, bookings: 1, bookedHours: '48.0' });

      expect((await owner.get('/reports/bookings?from=2027-03-02&to=2027-03-01')).status).toBe(422);
      expect((await owner.get('/reports/bookings?from=2025-01-01&to=2027-03-01')).status).toBe(422);
      expect((await owner.get('/reports/bookings')).status).toBe(422);
    });

    it('exports a table as CSV, records it, and defuses formulas', async () => {
      const b = await withBookings('Export Rentals');
      const { owner } = b;
      await t.platform.customer.update({
        where: { id: b.customer.id },
        data: { firstName: '=HYPERLINK("http://x")', lastName: 'Evil' },
      });
      const response = await owner.get(`/reports/export?report=bookings&${NOW}`);
      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toContain('text/csv');
      expect(response.headers['content-disposition']).toBe(
        `attachment; filename="bookings-${TODAY}-to-${TODAY}.csv"`,
      );
      const text = response.text;
      expect(text.charCodeAt(0)).toBe(0xfeff);
      const lines = text.slice(1).trim().split('\r\n');
      expect(lines).toHaveLength(6);
      expect(lines[0]).toContain('"Reference","Created (UTC)","Customer"');
      expect(
        lines.filter((line) => line.includes(`"'=HYPERLINK(""http://x"") Evil"`)),
      ).toHaveLength(5);
      expect(
        lines.some((line) => line.includes(b.out.reference) && line.endsWith(',2000.00')),
      ).toBe(true);
      expect(
        await t.platform.auditLog.count({
          where: { tenantId: b.tenantId, action: 'report.exported' },
        }),
      ).toBe(1);

      const overdue = await owner.get(`/reports/export?report=overdue&${NOW}`);
      expect(overdue.text).toContain(b.out.reference);
      expect((await owner.get(`/reports/export?report=nonsense&${NOW}`)).status).toBe(422);
    });

    it('shows each person only what their role and branches cover', async () => {
      const a = await withBookings('Scoped Rentals');
      const b = await business('Other Rentals');

      // Another business sees none of it, even when it names the first one's branch.
      expect((await read<BookingsReport>(b.owner, `/reports/bookings?${NOW}`)).created).toBe(0);
      expect(
        (await read<BookingsReport>(b.owner, `/reports/bookings?${NOW}&branchId=${a.main.id}`))
          .created,
      ).toBe(0);
      expect(
        (await read<DashboardMetrics>(b.owner, '/reports/dashboard/metrics')).bookings!.thisMonth,
      ).toBe(0);
      expect((await b.owner.get(`/reports/export?report=bookings&${NOW}`)).text).not.toContain(
        a.out.reference,
      );

      // Staff have no reports, and a dashboard without money.
      const staff = (await inviteAndAccept(t, a.owner, 'STAFF')).browser;
      for (const path of [
        'bookings',
        'rentals',
        'inventory',
        'financial',
        'analytics',
        'customers',
      ]) {
        expect((await staff.get(`/reports/${path}?${NOW}`)).status, path).toBe(403);
      }
      expect((await staff.get(`/reports/export?report=bookings&${NOW}`)).status).toBe(403);
      const staffDashboard = await read<DashboardMetrics>(staff, '/reports/dashboard/metrics');
      expect(staffDashboard.money).toBeNull();
      expect(staffDashboard.bookings!.thisMonth).toBe(5);
      expect(staffDashboard.branches!.every((row) => row.revenueThisMonth === null)).toBe(true);

      // An inventory manager has reports but not money, and cannot export collections.
      const stock = (await inviteAndAccept(t, a.owner, 'INVENTORY_MANAGER')).browser;
      expect((await stock.get(`/reports/inventory?${MARCH}`)).status).toBe(200);
      expect((await stock.get(`/reports/financial?${NOW}`)).status).toBe(403);
      expect((await stock.get(`/reports/export?report=collections&${NOW}`)).status).toBe(403);

      // A manager limited to the north branch gets the north branch, whatever they ask for.
      const manager = await inviteAndAccept(t, a.owner, 'BRANCH_MANAGER');
      await a.owner
        .put(`/members/${manager.membershipId}/branches`, { branchIds: [a.north.id] })
        .expect(200);
      const limited = manager.browser;
      expect((await read<BookingsReport>(limited, `/reports/bookings?${NOW}`)).created).toBe(2);
      expect(
        (await read<BookingsReport>(limited, `/reports/bookings?${NOW}&branchId=${a.main.id}`))
          .created,
      ).toBe(0);
      const limitedDashboard = await read<DashboardMetrics>(limited, '/reports/dashboard/metrics');
      expect(limitedDashboard.bookings!.thisMonth).toBe(2);
      expect(limitedDashboard.rentals).toMatchObject({ active: 0, overdue: 0 });
      expect(limitedDashboard.inventory!.units).toBe(1);
      expect(limitedDashboard.branches!.map((row) => row.name)).toEqual(['North branch']);
      expect((await read<RentalsReport>(limited, `/reports/rentals?${NOW}`)).overdueNow).toEqual(
        [],
      );
    });

    it('keeps analytics for plans that include advanced reports', async () => {
      const b = await business('Starter Rentals', 'STARTER');
      const refused = await b.owner.get(`/reports/analytics?${NOW}`);
      expect([refused.status, codeOf(refused)]).toEqual([403, 'FEATURE_NOT_IN_PLAN']);
      // The ordinary reports are in every plan.
      expect((await b.owner.get(`/reports/bookings?${NOW}`)).status).toBe(200);
      await usePlan(b.tenantId, 'PROFESSIONAL');
      expect((await b.owner.get(`/reports/analytics?${NOW}`)).status).toBe(200);
    });
  });

  // -------------------------------------------------------------------------
  describe('the assistant', () => {
    it('needs a plan that includes it', async () => {
      const b = await business('No Assistant Rentals', 'STARTER');
      for (const call of [
        b.owner.get('/ai/status'),
        b.owner.post('/ai/chat', { message: 'hello' }),
        b.owner.get('/ai/recommendations'),
      ]) {
        const refused = await call;
        expect([refused.status, codeOf(refused)]).toEqual([403, 'FEATURE_NOT_IN_PLAN']);
      }
    });

    it('answers from the records, with no outside service', async () => {
      const b = await withBookings('Asking Rentals');
      const { owner } = b;
      expect(await read<AiStatus>(owner, '/ai/status')).toMatchObject({
        enabled: true,
        provider: 'heuristic',
        builtIn: true,
      });

      const overdue = (await ask(owner, 'Which rentals are overdue?')).answer;
      expect(overdue).toMatchObject({
        role: 'ASSISTANT',
        intent: 'overdue',
        provider: 'heuristic',
      });
      expect(overdue.content).toContain(b.out.reference);
      expect(overdue.facts).toEqual([{ label: 'Overdue rentals', value: '1' }]);
      expect(overdue.links[0]).toEqual({
        label: `Booking ${b.out.reference}`,
        href: `/app/bookings/${b.out.id}`,
      });
      expect(Number(overdue.confidence)).toBeGreaterThanOrEqual(0.7);

      const status = (await ask(owner, `What is the status of ${b.cancelled.reference}?`)).answer;
      expect(status.intent).toBe('booking_status');
      expect(status.content).toContain('is cancelled');
      expect(status.content).toContain('Customer changed plans');

      const revenue = (await ask(owner, 'How much did we collect this month?')).answer;
      expect(revenue.intent).toBe('revenue');
      expect(revenue.facts).toContainEqual({ label: 'Collected', value: 'PHP 2,500.00' });
      expect(revenue.facts).toContainEqual({ label: 'Deposits held now', value: 'PHP 500.00' });

      // Three cars at the main branch are taken (out, confirmed, pending) and the north one too.
      const taken = (await ask(owner, `Is the ${b.carName} available on 2027-03-02?`)).answer;
      expect(taken.intent).toBe('availability');
      expect(taken.facts[0]).toEqual({ label: 'Free', value: '0 of 4' });
      // The car that is out and overdue is not offered again until it is returned.
      const free = (await ask(owner, `Is the ${b.carName} available on 2027-04-06?`)).answer;
      expect(free.facts[0]).toEqual({ label: 'Free', value: '3 of 4' });
      const which = (await ask(owner, 'Is anything available tomorrow?')).answer;
      expect(which.content).toContain('Which product do you mean?');
      expect(which.content).toContain(b.carName);

      const usage = (
        await ask(owner, 'Which products are underused from 2027-03-01 to 2027-03-31?')
      ).answer;
      expect(usage.intent).toBe('utilization');
      expect(usage.facts).toEqual([{ label: b.carName, value: '5.1% booked' }]);

      const pricing = (await ask(owner, 'Should we raise prices? from 2027-03-01 to 2027-03-31'))
        .answer;
      expect(pricing.intent).toBe('pricing');
      expect(pricing.content).toContain('Consider lowering');
      expect(pricing.content).toContain('suggestions only');

      const summary = (await ask(owner, 'Give me a summary of today')).answer;
      expect(summary.facts).toContainEqual({ label: 'Overdue', value: '1' });
      expect(summary.facts).toContainEqual({ label: 'Waiting for confirmation', value: '1' });

      const policy = (await ask(owner, 'What is our cancellation policy?')).answer;
      expect(policy.content).toContain('Free up to 48 hours before the start.');
      const paying = (await ask(owner, 'How do customers pay?')).answer;
      expect(paying.content).toContain('no payment instructions written down yet');

      const maintenance = (await ask(owner, 'What maintenance is open?')).answer;
      expect(maintenance.facts).toContainEqual({ label: 'Open work orders', value: '0' });
      const inventory = (await ask(owner, 'How many assets do we have?')).answer;
      expect(inventory.facts).toContainEqual({ label: 'Assets available', value: '4' });
      const demand = (await ask(owner, 'What is in demand today?')).answer;
      expect(demand.facts).toContainEqual({ label: 'Bookings made', value: '5' });

      const howTo = (await ask(owner, 'How do I check out a rental?')).answer;
      expect(howTo.intent).toBe('how_to');
      expect(howTo.content).toMatch(/^1\. /);

      const lost = (await ask(owner, 'purple monkey dishwasher')).answer;
      expect(lost).toMatchObject({ intent: 'unknown', confidence: '0.00', facts: [] });
      expect(lost.suggestions.length).toBeGreaterThan(0);

      // Asking changed nothing.
      expect(await t.platform.booking.count({ where: { tenantId: b.tenantId } })).toBe(5);
      expect(await t.platform.payment.count({ where: { tenantId: b.tenantId } })).toBe(1);

      expect((await owner.post('/ai/chat', { message: '   ' })).status).toBe(422);
      expect((await owner.post('/ai/chat', { message: 'x'.repeat(501) })).status).toBe(422);
    });

    it('tells nobody more than their role and branches allow', async () => {
      const a = await withBookings('Private Rentals');
      const b = await business('Curious Rentals');

      // Staff may use the assistant, but have no access to money.
      const staff = (await inviteAndAccept(t, a.owner, 'STAFF')).browser;
      const refused = (await ask(staff, 'How much revenue did we make this month?')).answer;
      expect(refused.intent).toBe('revenue');
      expect(refused.content).toContain('finance.read');
      expect(refused.content).not.toContain('PHP');
      expect(refused.facts).toEqual([]);
      const staffSummary = (await ask(staff, 'Give me a summary of today')).answer;
      expect(staffSummary.facts.map((fact) => fact.label)).not.toContain('Collected today');
      expect(staffSummary.facts).toContainEqual({ label: 'Overdue', value: '1' });
      expect((await read<AiStatus>(staff, '/ai/status')).examples).not.toContain(
        'How much revenue did we make this month?',
      );

      // A manager limited to the north branch hears nothing about the main branch.
      const manager = await inviteAndAccept(t, a.owner, 'BRANCH_MANAGER');
      await a.owner
        .put(`/members/${manager.membershipId}/branches`, { branchIds: [a.north.id] })
        .expect(200);
      const limited = manager.browser;
      expect((await ask(limited, 'Which rentals are overdue?')).answer.content).toBe(
        'No rentals are overdue right now.',
      );
      const hidden = (await ask(limited, `Status of ${a.out.reference}?`)).answer;
      expect(hidden.content).toContain('could not find a booking');
      const own = (await ask(limited, `Status of ${a.northBooking.reference}?`)).answer;
      expect(own.content).toContain('is confirmed');
      expect(
        (await ask(limited, `Is the ${a.carName} available on 2027-03-02?`)).answer.facts[0],
      ).toEqual({ label: 'Free', value: '0 of 1' });

      // Another business cannot look a booking up by its reference.
      const foreign = (await ask(b.owner, `Status of ${a.out.reference}?`)).answer;
      expect(foreign.content).toContain('could not find a booking');
      expect((await ask(b.owner, 'Which rentals are overdue?')).answer.content).toBe(
        'No rentals are overdue right now.',
      );
    });

    it('keeps conversations private, and takes feedback only from the asker', async () => {
      const a = await withBookings('Talking Rentals');
      const { owner } = a;
      const staff = (await inviteAndAccept(t, owner, 'STAFF')).browser;
      const b = await business('Listening Rentals');

      const first = await ask(owner, 'Which rentals are overdue?');
      expect(first.conversation.title).toBe('Which rentals are overdue?');
      expect(first.question).toMatchObject({ role: 'USER', intent: null, confidence: null });
      const second = await ask(owner, 'How do I check in a rental?', first.conversation.id);
      expect(second.conversation.id).toBe(first.conversation.id);

      const path = `/ai/conversations/${first.conversation.id}`;
      const detail = await read<AiConversationDetail>(owner, path);
      expect(detail.messages.map((message) => message.role)).toEqual([
        'USER',
        'ASSISTANT',
        'USER',
        'ASSISTANT',
      ]);
      expect(
        (await read<AiConversationSummary[]>(owner, '/ai/conversations')).map((row) => row.id),
      ).toEqual([first.conversation.id]);

      // Nobody else can list, read, continue, rate or delete it.
      const rate = `/ai/messages/${first.answer.id}/feedback`;
      for (const stranger of [staff, b.owner]) {
        expect(await read<AiConversationSummary[]>(stranger, '/ai/conversations')).toEqual([]);
        expect((await stranger.get(path)).status).toBe(404);
        const intrusion = { message: 'hello', conversationId: first.conversation.id };
        expect((await stranger.post('/ai/chat', intrusion)).status).toBe(404);
        expect((await stranger.post(rate, { rating: 'HELPFUL' })).status).toBe(404);
        expect((await stranger.delete(path)).status).toBe(404);
      }

      const rated = await ok<AiMessageInfo>(
        owner.post(rate, { rating: 'NOT_HELPFUL', comment: 'Wanted phone numbers too' }),
      );
      expect(rated.feedback).toBe('NOT_HELPFUL');
      await ok(owner.post(rate, { rating: 'HELPFUL' }));
      expect(await t.platform.aiFeedback.count({ where: { messageId: first.answer.id } })).toBe(1);
      expect((await read<AiConversationDetail>(owner, path)).messages[1]!.feedback).toBe('HELPFUL');
      // A question cannot be rated.
      expect(
        (await owner.post(`/ai/messages/${first.question.id}/feedback`, { rating: 'HELPFUL' }))
          .status,
      ).toBe(404);

      await owner.delete(path).expect(204);
      expect((await owner.get(path)).status).toBe(404);
      expect(await t.platform.aiMessage.count({ where: { tenantId: a.tenantId } })).toBe(0);
    });

    it('works suggestions out from the records, by role and branch', async () => {
      const a = await withBookings('Advised Rentals');
      const { owner } = a;
      expect(await read<AiRecommendationInfo[]>(owner, '/ai/recommendations')).toEqual([]);

      const found = await refresh(owner);
      const byKind = Object.fromEntries(found.map((row) => [row.kind, row]));
      expect(Object.keys(byKind).sort()).toEqual([
        'overdue_rentals',
        'pending_bookings',
        'pricing_lower',
      ]);
      expect(byKind.overdue_rentals).toMatchObject({
        title: '1 rental overdue',
        facts: [{ label: 'Overdue now', value: '1' }],
        link: '/app/rentals',
        status: 'OPEN',
      });
      expect(byKind.pending_bookings!.title).toBe('1 booking waiting to be confirmed');
      // One car is out, so the product was booked a little in the last 30 days.
      expect(byKind.pricing_lower!.title).toContain(a.carName);

      // Working them out again does not duplicate them.
      expect(await refresh(owner)).toHaveLength(3);

      // Dismissing one changes nothing else, and it does not come back this month.
      const resolve = `/ai/recommendations/${byKind.pending_bookings!.id}/resolve`;
      const dismissed = await ok<AiRecommendationInfo>(
        owner.post(resolve, { status: 'DISMISSED' }),
      );
      expect(dismissed.status).toBe('DISMISSED');
      expect((await owner.post(resolve, { status: 'DONE' })).status).toBe(409);
      expect((await refresh(owner)).map((row) => row.kind)).not.toContain('pending_bookings');
      expect(
        await read<AiRecommendationInfo[]>(owner, '/ai/recommendations?status=DISMISSED'),
      ).toHaveLength(1);
      expect(
        (await t.platform.booking.findUniqueOrThrow({ where: { id: a.pending.id } })).status,
      ).toBe('PENDING');

      // Once the rental is no longer overdue, the suggestion goes.
      await t.platform.rental.update({
        where: { id: a.rental.id },
        data: { dueAt: new Date(Date.now() + 86_400_000) },
      });
      expect((await refresh(owner)).map((row) => row.kind)).toEqual(['pricing_lower']);

      // A manager limited to the north branch sees only what is worked out for that branch.
      const manager = await inviteAndAccept(t, owner, 'BRANCH_MANAGER');
      await owner
        .put(`/members/${manager.membershipId}/branches`, { branchIds: [a.north.id] })
        .expect(200);
      const limited = manager.browser;
      expect(await read<AiRecommendationInfo[]>(limited, '/ai/recommendations')).toEqual([]);
      const northOnly = await refresh(limited);
      expect(northOnly.map((row) => row.kind)).toEqual(['underused_product']);
      expect(northOnly[0]!.facts).toContainEqual({ label: 'Units', value: '1' });
      const theirs = `/ai/recommendations/${byKind.pricing_lower!.id}/resolve`;
      expect((await limited.post(theirs, { status: 'DONE' })).status).toBe(404);
      // The owner's list is unchanged by it.
      expect(await read<AiRecommendationInfo[]>(owner, '/ai/recommendations')).toHaveLength(1);

      // Another business sees none of them.
      const b = await business('Unadvised Rentals');
      expect(await read<AiRecommendationInfo[]>(b.owner, '/ai/recommendations')).toEqual([]);
      expect((await b.owner.post(theirs, { status: 'DONE' })).status).toBe(404);
    });
  });
});
