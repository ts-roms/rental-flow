import { randomBytes } from 'node:crypto';
import type {
  BookingDetail,
  BookingStatus,
  BranchInfo,
  BusinessProfile,
  CategoryDetail,
  ContractInfo,
  CustomerInfo,
  DashboardStats,
  FinanceSummary,
  MaintenanceOverview,
  ProductDetail,
  RentalDetail,
} from '@rentflow/types';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Browser, bootTestApp, inviteAndAccept, type TestApp } from './harness.js';

let sequence = 0;
const unique = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(sequence += 1)}`;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** A date in Manila, the businesses' time zone, counted in days from today. */
const day = (offset: number) =>
  new Date(Date.now() + 8 * HOUR + offset * DAY).toISOString().slice(0, 10);
const at = (date: string, time = '09:00') => `${date}T${time}:00+08:00`;

/** The first moment of a date and the first moment after the last, as the web dashboard sends them. */
const instants = (from: string, to: string) => ({
  from: new Date(at(from, '00:00')).toISOString(),
  to: new Date(new Date(at(to, '00:00')).getTime() + DAY).toISOString(),
});

describe('Dashboard statistics', () => {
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

  async function ok<T>(response: Promise<{ status: number; body: { data: T } }>, status = 200) {
    const settled = await response;
    expect(settled.status, JSON.stringify(settled.body)).toBe(status);
    return settled.body.data;
  }
  const created = <T>(browser: Browser, path: string, body: object) =>
    ok<T>(browser.post(path, body), 201);
  const total = async (browser: Browser, path: string) => {
    const response = await browser.get(path);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return (response.body.meta as { pagination: { total: number } }).pagination.total;
  };
  const dashboard = (browser: Browser, query: Record<string, string>) =>
    browser.get(`/reports/dashboard?${new URLSearchParams(query).toString()}`);

  async function business(name: string) {
    const owner = new Browser(t);
    await owner.register(name);
    const tenantId = owner.context!.tenant!.id;
    await t.platform.subscription.update({
      where: { tenantId },
      data: { extraBranches: 5, extraUsers: 10 },
    });
    await created(owner, '/branches', { code: 'NORTH', name: 'North branch' });
    const branches: BranchInfo[] = (await owner.get('/branches').expect(200)).body.data;
    const main = branches.find((branch) => branch.isDefault)!;
    const north = branches.find((branch) => branch.code === 'NORTH')!;
    const profile: BusinessProfile = (await owner.get('/business').expect(200)).body.data;
    await owner
      .put('/business', { ...profile, taxRate: '0', taxInclusive: false, handoverPayment: 'NONE' })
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
    const product = async () => {
      const made = await created<ProductDetail>(owner, '/products', {
        categoryId: category.id,
        name: unique('Car'),
        inventoryModel: 'SERIALIZED',
      });
      await owner.patch(`/products/${made.id}/status`, { status: 'ACTIVE' }).expect(200);
      await owner
        .put(`/products/${made.id}/rates`, {
          rates: [
            { unit: 'HOUR', amount: '100' },
            { unit: 'DAY', amount: '1000' },
          ],
        })
        .expect(200);
      return made;
    };
    const asset = (productId: string, branchId = main.id) =>
      created<{ id: string }>(owner, '/assets', {
        productId,
        branchId,
        assetTag: unique('TAG').toUpperCase(),
      });
    const book = (productId: string, startsAt: string, endsAt: string, confirm = false) =>
      created<BookingDetail>(owner, '/bookings', {
        customerId: customer.id,
        branchId: main.id,
        startsAt,
        endsAt,
        items: [{ productId }],
        ...(confirm ? { status: 'CONFIRMED' } : {}),
      });
    return { owner, tenantId, main, north, product, asset, book };
  }

  /*
   * One business with something in every section, and a second business with
   * a little of its own, so a count that leaked across would show.
   */
  const period = { from: day(-3), to: day(60) };
  const previous = { from: day(100), to: day(110) };
  const asked = { ...period, prevFrom: previous.from, prevTo: previous.to };

  let a: Awaited<ReturnType<typeof business>>;
  let b: Awaited<ReturnType<typeof business>>;
  let rentalId: string;

  beforeAll(async () => {
    a = await business('Dashboard A Rentals');
    const car = await a.product();
    await a.asset(car.id);
    await a.asset(car.id);

    // Out with the customer, and late. Handed over early, so it holds its unit
    // from now: the bookings after it take the other unit.
    const out = await a.book(car.id, at(day(20)), at(day(21)), true);
    const contract = await created<ContractInfo>(a.owner, `/bookings/${out.id}/contracts`, {});
    await ok(
      a.owner.post(`/contracts/${contract.id}/acknowledge`, { signerName: 'Carla Customer' }),
    );
    rentalId = (await created<RentalDetail>(a.owner, '/rentals', { bookingId: out.id })).id;
    await t.platform.rental.update({
      where: { id: rentalId },
      data: { checkedOutAt: new Date(Date.now() - DAY), dueAt: new Date(Date.now() - 2 * HOUR) },
    });

    await a.book(car.id, at(day(10)), at(day(11)));
    const paid = await a.book(car.id, at(day(12)), at(day(13)), true);
    const cancelled = await a.book(car.id, at(day(14)), at(day(15)));
    await ok(a.owner.post(`/bookings/${cancelled.id}/cancel`, { reason: 'Changed plans' }));
    // Ends after the period's last midnight: it still overlaps the period.
    await a.book(car.id, at(day(60), '20:00'), at(day(61), '08:00'), true);
    // Starts after the period: counted only as waiting to be confirmed.
    await a.book(car.id, at(day(105)), at(day(106)));

    // Money in today, and a unit in the workshop.
    const payment = await a.owner.post(
      '/payments',
      { bookingId: paid.id, method: 'CASH', amount: '500' },
      { 'Idempotency-Key': randomBytes(16).toString('hex') },
    );
    expect(payment.status, JSON.stringify(payment.body)).toBe(201);
    const spare = await a.product();
    const workshop = await a.asset(spare.id);
    await ok(
      a.owner.post(`/assets/${workshop.id}/status`, { status: 'MAINTENANCE', reason: 'Service' }),
    );

    b = await business('Dashboard B Rentals');
    const bike = await b.product();
    await b.asset(bike.id);
    await b.book(bike.id, at(day(30)), at(day(31)));
  });

  const statuses = (counts: Partial<Record<BookingStatus, number>>) => ({
    DRAFT: 0,
    PENDING: 0,
    CONFIRMED: 0,
    CHECKED_OUT: 0,
    COMPLETED: 0,
    CANCELLED: 0,
    REJECTED: 0,
    EXPIRED: 0,
    NO_SHOW: 0,
    ...counts,
  });

  it('counts every section of the business in one answer', async () => {
    const stats = await ok<DashboardStats>(dashboard(a.owner, asked));

    expect(stats).toMatchObject({ period, previousPeriod: previous, timezone: 'Asia/Manila' });
    expect(stats.bookings).toEqual({
      current: {
        total: 5,
        byStatus: statuses({ PENDING: 1, CONFIRMED: 2, CHECKED_OUT: 1, CANCELLED: 1 }),
      },
      previous: { total: 1, byStatus: statuses({ PENDING: 1 }) },
      pending: 2,
    });
    expect(stats.customerRequests).toEqual({ open: 0 });
    expect(stats.rentals).toEqual({ active: 1, overdue: 1 });
    expect(stats.assets).toEqual({
      byStatus: { AVAILABLE: 2, MAINTENANCE: 1, DAMAGED: 0, LOST: 0, RETIRED: 0 },
    });
    expect(stats.maintenance).toMatchObject({ unitsOutOfService: 1, currency: 'PHP' });
    expect(stats.finance!.current).toMatchObject({ from: period.from, to: period.to });
    expect(stats.finance!.current.collections.total).toBe('500.00');
    expect(stats.finance!.previous).toMatchObject({ from: previous.from, to: previous.to });
    expect(stats.finance!.previous.collections.total).toBe('0.00');
  });

  it('gives the same figures as the pages it summarises', async () => {
    const stats = await ok<DashboardStats>(dashboard(a.owner, asked));
    const span = instants(period.from, period.to);
    const before = instants(previous.from, previous.to);
    const window = (range: { from: string; to: string }, status?: BookingStatus) =>
      `/bookings?pageSize=1&from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}${status ? `&status=${status}` : ''}`;

    expect(stats.bookings!.current.total).toBe(await total(a.owner, window(span)));
    expect(stats.bookings!.previous.total).toBe(await total(a.owner, window(before)));
    for (const status of ['PENDING', 'CONFIRMED', 'CHECKED_OUT', 'COMPLETED'] as const) {
      expect(stats.bookings!.current.byStatus[status], status).toBe(
        await total(a.owner, window(span, status)),
      );
    }
    expect(stats.bookings!.pending).toBe(
      await total(a.owner, '/bookings?pageSize=1&status=PENDING'),
    );
    expect(stats.rentals).toEqual({
      active: await total(a.owner, '/rentals?pageSize=1&status=ACTIVE'),
      overdue: await total(a.owner, '/rentals?pageSize=1&overdue=true'),
    });
    for (const status of ['AVAILABLE', 'MAINTENANCE', 'DAMAGED', 'LOST'] as const) {
      expect(stats.assets!.byStatus[status], status).toBe(
        await total(a.owner, `/assets?pageSize=1&status=${status}`),
      );
    }
    expect(stats.customerRequests).toEqual(
      await ok<{ open: number }>(a.owner.get('/customer-requests/open-count')),
    );
    expect(stats.maintenance).toEqual(
      await ok<MaintenanceOverview>(a.owner.get('/maintenance/overview')),
    );
    expect(stats.finance).toEqual({
      current: await ok<FinanceSummary>(
        a.owner.get(`/finance/summary?from=${period.from}&to=${period.to}`),
      ),
      previous: await ok<FinanceSummary>(
        a.owner.get(`/finance/summary?from=${previous.from}&to=${previous.to}`),
      ),
    });
  });

  it('compares with the same number of days just before, when no previous period is given', async () => {
    const stats = await ok<DashboardStats>(dashboard(a.owner, period));
    // 64 days, so the 64 days before.
    expect(stats.previousPeriod).toEqual({ from: day(-67), to: day(-4) });
    expect(stats.bookings!.previous).toEqual({ total: 0, byStatus: statuses({}) });
  });

  it('refuses a period it cannot read', async () => {
    const problems = async (query: Record<string, string>) => {
      const response = await dashboard(a.owner, query);
      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe('VALIDATION_FAILED');
      return (response.body.error.details as { path: string }[]).map((detail) => detail.path);
    };
    expect(await problems({ to: period.to })).toContain('from');
    expect(await problems({ from: '2026-02-30', to: period.to })).toContain('from');
    expect(await problems({ from: period.to, to: period.from })).toContain('to');
    expect(await problems({ from: '2025-01-01', to: '2026-12-31' })).toContain('to');
    expect(await problems({ ...period, prevFrom: previous.from })).toContain('prevTo');
  });

  it('asks who is calling', async () => {
    const stranger = new Browser(t);
    const response = await dashboard(stranger, period);
    expect(response.status).toBe(401);
  });

  describe('permissions', () => {
    const sectionsOf = (stats: DashboardStats) =>
      (
        ['bookings', 'customerRequests', 'rentals', 'assets', 'maintenance', 'finance'] as const
      ).filter((section) => stats[section] !== undefined);

    it('leaves out what an accountant cannot read', async () => {
      const { browser } = await inviteAndAccept(t, a.owner, 'ACCOUNTANT');
      const stats = await ok<DashboardStats>(dashboard(browser, asked));
      expect(sectionsOf(stats)).toEqual(['bookings', 'customerRequests', 'rentals', 'finance']);
      expect(stats.bookings!.current.total).toBe(5);
    });

    it('leaves out the money for an inventory manager', async () => {
      const { browser } = await inviteAndAccept(t, a.owner, 'INVENTORY_MANAGER');
      const stats = await ok<DashboardStats>(dashboard(browser, asked));
      expect(sectionsOf(stats)).toEqual([
        'bookings',
        'customerRequests',
        'rentals',
        'assets',
        'maintenance',
      ]);
    });

    it('answers with only the section a custom role can read, and refuses a role that reads none', async () => {
      const { browser, membershipId } = await inviteAndAccept(t, a.owner, 'STAFF');
      const assetsOnly = await created<{ id: string }>(a.owner, '/roles', {
        name: unique('Assets only'),
        permissions: ['inventory.read'],
      });
      await a.owner.put(`/members/${membershipId}/roles`, { roleIds: [assetsOnly.id] }).expect(200);
      const stats = await ok<DashboardStats>(dashboard(browser, asked));
      expect(sectionsOf(stats)).toEqual(['assets']);
      expect(stats.assets!.byStatus.MAINTENANCE).toBe(1);

      const nothing = await created<{ id: string }>(a.owner, '/roles', {
        name: unique('Nothing'),
        permissions: [],
      });
      await a.owner.put(`/members/${membershipId}/roles`, { roleIds: [nothing.id] }).expect(200);
      const refused = await dashboard(browser, asked);
      expect(refused.status).toBe(403);
      expect(refused.body.error.code).toBe('PERMISSION_DENIED');
    });

    it('counts only the branches a member is restricted to', async () => {
      const { browser, membershipId } = await inviteAndAccept(t, a.owner, 'BRANCH_MANAGER');
      await a.owner
        .put(`/members/${membershipId}/branches`, { branchIds: [a.north.id] })
        .expect(200);
      const stats = await ok<DashboardStats>(dashboard(browser, asked));
      // Everything this business has is at its main branch.
      expect(stats.bookings).toMatchObject({ current: { total: 0 }, pending: 0 });
      expect(stats.rentals).toEqual({ active: 0, overdue: 0 });
      expect(stats.assets!.byStatus.AVAILABLE).toBe(0);
      expect(stats.finance!.current.collections.total).toBe('0.00');
      expect(stats.bookings!.current.total).toBe(
        await total(
          browser,
          `/bookings?pageSize=1&from=${encodeURIComponent(instants(period.from, period.to).from)}&to=${encodeURIComponent(instants(period.from, period.to).to)}`,
        ),
      );
    });
  });

  describe('tenant isolation', () => {
    it("counts only the caller's own business", async () => {
      const stats = await ok<DashboardStats>(dashboard(b.owner, asked));
      expect(stats.bookings).toEqual({
        current: { total: 1, byStatus: statuses({ PENDING: 1 }) },
        previous: { total: 0, byStatus: statuses({}) },
        pending: 1,
      });
      expect(stats.rentals).toEqual({ active: 0, overdue: 0 });
      expect(stats.assets!.byStatus).toEqual({
        AVAILABLE: 1,
        MAINTENANCE: 0,
        DAMAGED: 0,
        LOST: 0,
        RETIRED: 0,
      });
      expect(stats.maintenance!.unitsOutOfService).toBe(0);
      expect(stats.finance!.current.collections.total).toBe('0.00');
      // And A's figures hold only A's records, as the first test showed exactly.
      const ofA = await ok<DashboardStats>(dashboard(a.owner, asked));
      expect(ofA.bookings!.current.total).toBe(5);
    });

    it('ignores a business named in the request', async () => {
      const own = await ok<DashboardStats>(dashboard(b.owner, asked));
      const query = new URLSearchParams({ ...asked, tenantId: a.tenantId }).toString();
      const named = await b.owner
        .get(`/reports/dashboard?${query}`)
        .set('X-Tenant-Id', a.tenantId)
        .expect(200);
      expect(named.body.data).toEqual(own);
    });
  });
});
