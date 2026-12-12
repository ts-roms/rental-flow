import request from 'supertest';
import { randomBytes } from 'node:crypto';
import type {
  AuthContext,
  BillingOverview,
  BranchInfo,
  InvoiceInfo,
  PlanInfo,
  PlatformTenantDetail,
  RoleInfo,
} from '@rentflow/types';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PasswordService } from '../src/common/security/password.service.js';
import {
  Browser,
  PASSWORD,
  bootTestApp,
  inviteAndAccept,
  uniqueEmail,
  type TestApp,
} from './harness.js';

const DAY = 24 * 60 * 60 * 1000;
/** Subscription dates for a 30-day period that ended a second ago. */
const periodJustEnded = () => ({
  currentPeriodStart: new Date(Date.now() - 30 * DAY),
  currentPeriodEnd: new Date(Date.now() - 1000),
});
const key = () => randomBytes(16).toString('hex');
const branch = (code: string) => ({ code, name: `Branch ${code}` });

describe('SaaS administration and subscriptions', () => {
  let t: TestApp;
  let admin: Browser;
  let plans: PlanInfo[];
  const plan = (planKey: string): PlanInfo => plans.find((p) => p.key === planKey)!;

  /** A fresh business with its signed-in owner. */
  async function business(name: string) {
    const owner = new Browser(t);
    const { email } = await owner.register(name);
    return { owner, email, tenantId: owner.context!.tenant!.id };
  }

  /** The administrator puts a business on a plan directly. */
  async function setPlan(
    tenantId: string,
    planKey: string,
    extras: { extraUsers?: number; extraBranches?: number } = {},
  ): Promise<PlatformTenantDetail> {
    const response = await admin
      .put(`/platform/tenants/${tenantId}/subscription`, {
        planId: plan(planKey).id,
        interval: 'MONTHLY',
        extraUsers: 0,
        extraBranches: 0,
        extraStorageMb: 0,
        trialEndsAt: null,
        ...extras,
      })
      .expect(200);
    return response.body.data;
  }

  /** Ends the trial as if the first paid period had just started. */
  async function startPaidPeriod(tenantId: string): Promise<void> {
    const start = new Date();
    await t.platform.subscription.update({
      where: { tenantId },
      data: {
        status: 'ACTIVE',
        trialEndsAt: null,
        currentPeriodStart: start,
        currentPeriodEnd: new Date(start.getTime() + 30 * DAY),
      },
    });
  }

  const overview = async (browser: Browser): Promise<BillingOverview> =>
    (await browser.get('/billing').expect(200)).body.data;
  const invoices = async (browser: Browser): Promise<InvoiceInfo[]> =>
    (await browser.get('/billing/invoices').expect(200)).body.data;
  const runCycle = () => admin.post('/platform/billing/run-cycle');
  const detail = async (tenantId: string): Promise<PlatformTenantDetail> =>
    (await admin.get(`/platform/tenants/${tenantId}`).expect(200)).body.data;
  const changePlan = (browser: Browser, planKey: string, interval = 'MONTHLY') =>
    browser.post('/billing/change-plan', { planId: plan(planKey).id, interval });

  beforeAll(async () => {
    t = await bootTestApp();
    const email = uniqueEmail('platform-admin');
    await t.platform.user.create({
      data: {
        email,
        firstName: 'Pat',
        lastName: 'Platform',
        passwordHash: await t.app.get(PasswordService).hash(PASSWORD),
        isPlatformAdmin: true,
        emailVerifiedAt: new Date(),
      },
    });
    admin = new Browser(t);
    expect((await admin.login(email)).status).toBe(200);
    plans = (await admin.get('/platform/plans').expect(200)).body.data;
  });
  beforeEach(() => t.resetRateLimits());
  afterAll(() => t?.close());

  describe('a newly registered business', () => {
    it('starts with a trial on the default plan, a default branch, and settings', async () => {
      const { owner } = await business('Provisioned Rentals');
      const context = owner.context!;
      expect(context.subscriptionStatus).toBe('TRIALING');
      expect(context.branchIds).toBeNull();
      expect(context.memberships).toEqual([
        expect.objectContaining({ tenantId: context.tenant!.id, tenantStatus: 'ACTIVE' }),
      ]);

      const billing = await overview(owner);
      const settings = (await admin.get('/platform/settings').expect(200)).body.data;
      expect(billing.subscription.plan.key).toBe(settings.defaultPlanKey);
      expect(billing.subscription.trialEndsAt).not.toBeNull();
      expect(billing.usage).toEqual({
        users: 1,
        branches: 1,
        bookingsThisMonth: 0,
        storageBytes: 0,
        businessTypes: 0,
      });
      expect(billing.outstandingBalance).toBe('0.00');
      expect([...context.features].sort()).toEqual([...billing.subscription.plan.features].sort());

      const branches: BranchInfo[] = (await owner.get('/branches').expect(200)).body.data;
      expect(branches).toEqual([
        expect.objectContaining({ code: 'MAIN', isDefault: true, status: 'ACTIVE' }),
      ]);
      const profile = (await owner.get('/business').expect(200)).body.data;
      expect(profile).toMatchObject({ currency: 'PHP', timezone: 'Asia/Manila', taxRate: '0.00' });
      expect(profile.businessHours.sun).toBeNull();
      expect(await invoices(owner)).toEqual([]);
    });

    it('tells visitors the prices are demo prices until an administrator says otherwise', async () => {
      const notice = async () =>
        (await request(t.app.getHttpServer()).get('/api/v1/public/plans/notice').expect(200)).body
          .data;
      const before = (await admin.get('/platform/settings').expect(200)).body.data;
      expect(before.demoPrices).toBe(true);
      expect(await notice()).toEqual({ demoPrices: true });
      try {
        await admin.put('/platform/settings', { ...before, demoPrices: false }).expect(200);
        expect(await notice()).toEqual({ demoPrices: false });
      } finally {
        await admin.put('/platform/settings', before).expect(200);
      }
    });

    it('waits for approval when the platform requires it', async () => {
      const before = (await admin.get('/platform/settings').expect(200)).body.data;
      await admin
        .put('/platform/settings', { ...before, tenantApprovalRequired: true })
        .expect(200);
      const owner = new Browser(t);
      let email: string;
      try {
        ({ email } = await owner.register('Awaiting Approval Rentals'));
      } finally {
        await admin.put('/platform/settings', before).expect(200);
      }
      expect(owner.context!.tenant).toBeNull();
      expect(owner.context!.memberships).toEqual([
        expect.objectContaining({ tenantStatus: 'PENDING' }),
      ]);
      const tenantId = owner.context!.memberships[0]!.tenantId;
      expect((await owner.get('/members')).body.error.code).toBe('NO_TENANT_CONTEXT');

      // Signing in again is allowed, so the person can be told what is happening.
      const again = new Browser(t);
      expect((await again.login(email)).status).toBe(200);
      expect(again.context!.tenant).toBeNull();

      t.mail.sent.length = 0;
      const approved: PlatformTenantDetail = (
        await admin.post(`/platform/tenants/${tenantId}/approve`)
      ).body.data;
      expect(approved.status).toBe('ACTIVE');
      expect(approved.approvedAt).not.toBeNull();
      expect(t.mail.sent.map((mail) => mail.to)).toContain(email);
      expect((await admin.post(`/platform/tenants/${tenantId}/approve`)).status).toBe(409);

      // A session that started with no business picks it up by switching to it.
      expect((await again.post('/auth/switch-tenant', { tenantId })).status).toBe(200);
      expect((await again.me()).body.data.tenant.id).toBe(tenantId);
      await again.get('/members').expect(200);
    });
  });

  describe('platform administration is closed to everyone else', () => {
    const routes: [method: 'get' | 'post' | 'put', path: string][] = [
      ['get', '/platform/dashboard'],
      ['get', '/platform/tenants'],
      ['get', '/platform/plans'],
      ['get', '/platform/invoices'],
      ['get', '/platform/settings'],
      ['get', '/platform/audit-logs'],
      ['post', '/platform/billing/run-cycle'],
      ['post', '/platform/plans'],
      ['put', '/platform/settings'],
    ];

    it('refuses an anonymous caller', async () => {
      const anonymous = new Browser(t);
      for (const [, path] of routes.filter(([method]) => method === 'get')) {
        expect((await anonymous.get(path)).status, path).toBe(401);
      }
    });

    it('refuses a business owner, who holds every tenant permission', async () => {
      const { owner, tenantId } = await business('Not An Admin Rentals');
      for (const [method, path] of routes) {
        const response = method === 'get' ? await owner.get(path) : await owner[method](path, {});
        expect(response.status, path).toBe(403);
        expect(response.body.error.code, path).toBe('PLATFORM_ADMIN_REQUIRED');
      }
      for (const action of ['approve', 'suspend', 'reactivate', 'archive']) {
        const response = await owner.post(`/platform/tenants/${tenantId}/${action}`, {
          reason: 'self-service',
        });
        expect(response.body.error.code, action).toBe('PLATFORM_ADMIN_REQUIRED');
      }
      const upgrade = await owner.put(`/platform/tenants/${tenantId}/subscription`, {
        planId: plan('ENTERPRISE').id,
        interval: 'MONTHLY',
        extraUsers: 0,
        extraBranches: 0,
        extraStorageMb: 0,
      });
      expect(upgrade.status).toBe(403);
      expect((await overview(owner)).subscription.plan.key).not.toBe('ENTERPRISE');
    });

    it('shows an administrator the dashboard, tenants, and audit log', async () => {
      const { tenantId } = await business('Findable Zebra Rentals');
      const dashboard = (await admin.get('/platform/dashboard').expect(200)).body.data;
      expect(dashboard.tenants.ACTIVE).toBeGreaterThan(0);
      expect(dashboard.monthlyRecurringRevenue).toMatch(/^\d+\.\d{2}$/);

      const found = await admin.get('/platform/tenants?q=findable%20zebra').expect(200);
      expect(found.body.data.map((tenant: { id: string }) => tenant.id)).toContain(tenantId);
      expect(found.body.meta.pagination.total).toBeGreaterThan(0);

      const shown = await detail(tenantId);
      expect(shown.owners).toHaveLength(1);
      expect(shown.usage).toEqual({
        users: 1,
        branches: 1,
        bookingsThisMonth: 0,
        storageBytes: 0,
        businessTypes: 0,
      });

      const audit = await admin.get(`/platform/audit-logs?tenantId=${tenantId}`).expect(200);
      expect(audit.body.data.map((entry: { action: string }) => entry.action)).toContain(
        'tenant.registered',
      );
    });
  });

  describe('plan limits are enforced by the API', () => {
    it('refuses a branch beyond the limit, until an extra is granted', async () => {
      const { owner, tenantId } = await business('One Branch Rentals');
      await setPlan(tenantId, 'STARTER');

      const refused = await owner.post('/branches', branch('SECOND'));
      expect(refused.status).toBe(409);
      expect(refused.body.error.code).toBe('PLAN_LIMIT_REACHED');

      await setPlan(tenantId, 'STARTER', { extraBranches: 1 });
      expect((await owner.post('/branches', branch('SECOND'))).status).toBe(201);
      expect((await owner.post('/branches', branch('THIRD'))).status).toBe(409);

      // Deactivating frees the slot; reactivating needs it back.
      const all: BranchInfo[] = (await owner.get('/branches').expect(200)).body.data;
      const second = all.find((b) => b.code === 'SECOND')!;
      await owner.patch(`/branches/${second.id}/status`, { status: 'INACTIVE' }).expect(200);
      expect((await owner.post('/branches', branch('THIRD'))).status).toBe(201);
      const reactivate = await owner.patch(`/branches/${second.id}/status`, { status: 'ACTIVE' });
      expect(reactivate.body.error.code).toBe('PLAN_LIMIT_REACHED');
    });

    it('lets exactly one of several simultaneous requests take the last slot', async () => {
      const { owner, tenantId } = await business('Racing Branches Rentals');
      await setPlan(tenantId, 'BASIC'); // two branches: one slot left
      const results = await Promise.all(
        ['RACE-A', 'RACE-B', 'RACE-C', 'RACE-D'].map((code) =>
          owner.post('/branches', branch(code)),
        ),
      );
      expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
      expect((await overview(owner)).usage.branches).toBe(2);
    });

    it('counts pending invitations as seats', async () => {
      const { owner, tenantId } = await business('Three Seats Rentals');
      await setPlan(tenantId, 'STARTER'); // three users
      const roles = (await owner.get('/roles').expect(200)).body.data as {
        id: string;
        key: string;
      }[];
      const roleId = roles.find((role) => role.key === 'STAFF')!.id;
      const invite = () => owner.post('/invitations', { email: uniqueEmail('seat'), roleId });

      await inviteAndAccept(t, owner, 'STAFF');
      const pending = await invite();
      expect(pending.status).toBe(201);
      expect((await overview(owner)).usage.users).toBe(3);

      const refused = await invite();
      expect(refused.status).toBe(409);
      expect(refused.body.error.code).toBe('PLAN_LIMIT_REACHED');

      await owner.delete(`/invitations/${pending.body.data.id}`).expect(204);
      expect((await invite()).status).toBe(201);
    });

    it('refuses features the plan does not include', async () => {
      const { owner, tenantId } = await business('No Extras Rentals');
      await setPlan(tenantId, 'STARTER');
      expect((await owner.me()).body.data.features).toEqual([]);

      const role = await owner.post('/roles', { name: 'Custom', permissions: [] });
      expect(role.status).toBe(403);
      expect(role.body.error.code).toBe('FEATURE_NOT_IN_PLAN');
      expect((await owner.get('/audit-logs')).body.error.code).toBe('FEATURE_NOT_IN_PLAN');

      await setPlan(tenantId, 'BASIC');
      expect((await owner.post('/roles', { name: 'Custom', permissions: [] })).status).toBe(201);
      await owner.get('/audit-logs').expect(200);
    });
  });

  describe('branches and branch restriction', () => {
    it('keeps codes unique, one default, and the default active', async () => {
      const { owner } = await business('Branchy Rentals');
      const created: BranchInfo = (await owner.post('/branches', branch('north'))).body.data;
      expect(created.code).toBe('NORTH');

      const duplicate = await owner.post('/branches', branch('NORTH'));
      expect(duplicate.status).toBe(422);
      expect(duplicate.body.error.details[0].path).toBe('code');

      const list = async (): Promise<BranchInfo[]> =>
        (await owner.get('/branches').expect(200)).body.data;
      const main = (await list()).find((b) => b.isDefault)!;
      const refuse = await owner.patch(`/branches/${main.id}/status`, { status: 'INACTIVE' });
      expect(refuse.status).toBe(409);

      expect((await owner.post(`/branches/${created.id}/default`)).status).toBe(200);
      expect((await list()).filter((b) => b.isDefault).map((b) => b.code)).toEqual(['NORTH']);
      await owner.patch(`/branches/${main.id}/status`, { status: 'INACTIVE' }).expect(200);
      expect((await owner.post(`/branches/${main.id}/default`)).status).toBe(409);
    });

    it('confines a restricted member to their branches', async () => {
      const { owner } = await business('Restricted Rentals');
      const other = await business('Somebody Else Rentals');
      const north: BranchInfo = (await owner.post('/branches', branch('NORTH'))).body.data;
      const foreign: BranchInfo = (await other.owner.get('/branches').expect(200)).body.data[0];
      const manager = await inviteAndAccept(t, owner, 'BRANCH_MANAGER');

      const crossTenant = await owner.put(`/members/${manager.membershipId}/branches`, {
        branchIds: [foreign.id],
      });
      expect(crossTenant.status).toBe(422);

      const updated = await owner
        .put(`/members/${manager.membershipId}/branches`, { branchIds: [north.id] })
        .expect(200);
      expect(updated.body.data.branchIds).toEqual([north.id]);

      expect((await manager.browser.me()).body.data.branchIds).toEqual([north.id]);
      const visible: BranchInfo[] = (await manager.browser.get('/branches').expect(200)).body.data;
      expect(visible.map((b) => b.code)).toEqual(['NORTH']);

      // Deactivating the branch lifts the restriction rather than stranding the member.
      await owner.patch(`/branches/${north.id}/status`, { status: 'INACTIVE' }).expect(200);
      expect((await manager.browser.me()).body.data.branchIds).toBeNull();
    });
  });

  describe('business settings', () => {
    it('updates the profile and reflects it in the session', async () => {
      const { owner } = await business('Before Rename Rentals');
      const profile = (await owner.get('/business').expect(200)).body.data;
      const { slug: _slug, ...editable } = profile;
      const updated = await owner
        .put('/business', {
          ...editable,
          name: 'After Rename Rentals',
          currency: 'usd',
          timezone: 'Asia/Singapore',
          taxRate: '12',
          taxInclusive: true,
          contactEmail: 'Hello@Example.Test',
          businessHours: { ...profile.businessHours, sun: { open: '10:00', close: '16:00' } },
        })
        .expect(200);
      expect(updated.body.data).toMatchObject({
        name: 'After Rename Rentals',
        currency: 'USD',
        timezone: 'Asia/Singapore',
        taxRate: '12.00',
        taxInclusive: true,
        contactEmail: 'hello@example.test',
        slug: profile.slug,
      });
      expect((await owner.me()).body.data.tenant).toMatchObject({
        name: 'After Rename Rentals',
        currency: 'USD',
        timezone: 'Asia/Singapore',
      });

      const invalid = await owner.put('/business', {
        ...editable,
        timezone: 'Mars/Olympus',
        taxRate: '120',
        businessHours: { ...profile.businessHours, mon: { open: '18:00', close: '09:00' } },
      });
      expect(invalid.status).toBe(422);
      const paths: string[] = invalid.body.error.details.map((d: { path: string }) => d.path);
      expect(paths).toEqual(expect.arrayContaining(['timezone', 'taxRate']));
      expect(paths.some((path) => path.startsWith('businessHours.mon'))).toBe(true);
    });

    it('needs settings.manage to change anything', async () => {
      const { owner } = await business('Read Only Settings Rentals');
      const manager = await inviteAndAccept(t, owner, 'BRANCH_MANAGER'); // settings.read only
      const profile = (await manager.browser.get('/business').expect(200)).body.data;
      const { slug: _slug, ...editable } = profile;
      expect((await manager.browser.put('/business', editable)).status).toBe(403);
      const holiday = { date: '2027-01-01', name: 'New Year' };
      expect((await manager.browser.post('/business/holidays', holiday)).status).toBe(403);
      const staff = await inviteAndAccept(t, owner, 'STAFF');
      expect((await staff.browser.get('/business')).status).toBe(403);
      expect((await staff.browser.get('/billing')).status).toBe(403);
    });

    it('keeps one holiday per date and scope', async () => {
      const { owner } = await business('Holiday Rentals');
      const main: BranchInfo = (await owner.get('/branches').expect(200)).body.data[0];
      const holiday = { date: '2027-12-25', name: 'Christmas Day' };
      const created = await owner.post('/business/holidays', holiday);
      expect(created.status).toBe(201);
      expect(created.body.data).toMatchObject({ ...holiday, branchId: null });
      expect((await owner.post('/business/holidays', holiday)).status).toBe(409);
      // The same date for one branch is a different scope.
      const scoped = await owner.post('/business/holidays', { ...holiday, branchId: main.id });
      expect(scoped.status).toBe(201);
      const impossible = await owner.post('/business/holidays', {
        date: '2027-02-30',
        name: 'Nope',
      });
      expect(impossible.status).toBe(422);
      await owner.delete(`/business/holidays/${created.body.data.id}`).expect(204);
      expect((await owner.get('/business/holidays').expect(200)).body.data).toHaveLength(1);
    });
  });

  describe('modules a plan does not include', () => {
    const rule = { name: 'Weekend', type: 'WEEKEND', adjustmentPercent: '10' };
    const code = { code: 'SAVE10', type: 'PERCENT', value: '10' };
    const wording = { event: 'booking.confirmed', channel: 'EMAIL', subject: 'Hi', body: 'Hello' };

    it('closes maintenance, pricing rules, discount codes and wording on Starter', async () => {
      const { owner, tenantId } = await business('Gated Rentals');
      await setPlan(tenantId, 'STARTER');
      const refused = [
        await owner.get('/maintenance/overview'),
        await owner.get('/maintenance/requests'),
        await owner.post('/pricing-rules', rule),
        await owner.post('/discount-codes', code),
        await owner.put('/notifications/templates', wording),
        await owner.post('/notifications/templates/preview', wording),
      ];
      for (const response of refused) {
        expect([response.status, response.body.error.code]).toEqual([403, 'FEATURE_NOT_IN_PLAN']);
      }
      // What was set up before stays readable, so it can be reviewed or removed.
      expect((await owner.get('/pricing-rules')).status).toBe(200);
      expect((await owner.get('/discount-codes')).status).toBe(200);
      expect((await owner.get('/notifications/settings')).status).toBe(200);
      const me = await owner.me();
      expect(me.body.data.features).toEqual([]);
    });

    it('opens them on a plan that lists them', async () => {
      const { owner, tenantId } = await business('Open Rentals');
      await setPlan(tenantId, 'BASIC');
      expect((await owner.get('/maintenance/overview')).body.error.code).toBe(
        'FEATURE_NOT_IN_PLAN',
      );
      const basicRule = await owner.post('/pricing-rules', rule);
      expect(basicRule.status, JSON.stringify(basicRule.body)).not.toBe(403);

      await setPlan(tenantId, 'PROFESSIONAL');
      expect((await owner.get('/maintenance/overview')).status).toBe(200);
      const preview = await owner.post('/notifications/templates/preview', wording);
      expect(preview.body.error?.code).not.toBe('FEATURE_NOT_IN_PLAN');
      expect(plan('PROFESSIONAL').features).toEqual(
        expect.arrayContaining([
          'maintenance',
          'online_booking',
          'pricing_rules',
          'notification_templates',
        ]),
      );
      expect(plan('STARTER').features).toEqual([]);
    });

    it('lets every plan change its built-in roles, while custom roles stay a feature', async () => {
      const { owner, tenantId } = await business('Starter Roles Rentals');
      await setPlan(tenantId, 'STARTER');
      const roles: RoleInfo[] = (await owner.get('/roles').expect(200)).body.data;
      const cashier = roles.find((candidate) => candidate.key === 'CASHIER')!;
      const custom = await owner.post('/roles', { name: 'Night Shift', permissions: [] });
      expect([custom.status, custom.body.error.code]).toEqual([403, 'FEATURE_NOT_IN_PLAN']);
      const changed = await owner.put(`/roles/${cashier.id}/permissions`, {
        permissions: [...cashier.permissions, 'customers.manage'],
      });
      expect(changed.status, JSON.stringify(changed.body)).toBe(200);
      expect(changed.body.data.isCustomized).toBe(true);
    });
  });

  describe('changing plan', () => {
    it('switches at once during the trial, without an invoice', async () => {
      const { owner } = await business('Trial Switch Rentals');
      const changed = await changePlan(owner, 'BASIC', 'ANNUAL');
      expect(changed.status).toBe(200);
      expect(changed.body.data.subscription).toMatchObject({
        status: 'TRIALING',
        interval: 'ANNUAL',
        plan: expect.objectContaining({ key: 'BASIC' }),
      });
      expect(await invoices(owner)).toEqual([]);
      expect((await changePlan(owner, 'BASIC', 'ANNUAL')).status).toBe(409);
    });

    it('upgrades now with an invoice, and schedules a downgrade for the period end', async () => {
      const { owner, tenantId } = await business('Upgrade Rentals');
      await setPlan(tenantId, 'BASIC');
      await startPaidPeriod(tenantId);

      const upgraded = await changePlan(owner, 'PROFESSIONAL');
      expect(upgraded.status).toBe(200);
      expect(upgraded.body.data.subscription.plan.key).toBe('PROFESSIONAL');
      const [invoice] = await invoices(owner);
      expect(invoice).toMatchObject({ status: 'OPEN', subtotal: '3999.00' });
      expect(invoice!.balance).toBe(invoice!.total);
      expect(upgraded.body.data.outstandingBalance).toBe(invoice!.total);

      const downgraded = await changePlan(owner, 'STARTER');
      expect(downgraded.body.data.subscription.plan.key).toBe('PROFESSIONAL');
      expect(downgraded.body.data.subscription.pendingPlan.key).toBe('STARTER');
      expect(await invoices(owner)).toHaveLength(1);

      const kept = await owner.post('/billing/cancel-pending-change');
      expect(kept.body.data.subscription.pendingPlan).toBeNull();
      expect((await owner.post('/billing/cancel-pending-change')).status).toBe(409);
    });

    it('credits the unused part of a paid period on upgrade', async () => {
      const { owner, tenantId } = await business('Prorated Rentals');
      await setPlan(tenantId, 'BASIC');
      // The trial ends; the cycle issues the first BASIC invoice, which is then paid.
      await t.platform.subscription.update({
        where: { tenantId },
        data: periodJustEnded(),
      });
      expect((await runCycle()).status).toBe(200);
      const [first] = await invoices(owner);
      const paid = await admin.post(`/platform/invoices/${first!.id}/payments`, {
        amount: first!.total,
        method: 'BANK_TRANSFER',
        receivedAt: new Date().toISOString(),
        idempotencyKey: key(),
      });
      expect(paid.status).toBe(200);

      expect((await changePlan(owner, 'PROFESSIONAL')).status).toBe(200);
      const latest = (await invoices(owner))[0]!;
      expect(latest.lines).toHaveLength(2);
      const credit = Number(latest.lines[1]!.amount);
      // Almost the whole BASIC month is unused, so almost all of 1999.00 comes back.
      expect(credit).toBeGreaterThanOrEqual(-1999);
      expect(credit).toBeLessThan(-1990);
      expect(Number(latest.subtotal)).toBeCloseTo(3999 + credit, 2);
    });

    it('sells extra main categories: free in a trial, invoiced for the rest of a paid period', async () => {
      const { owner, tenantId } = await business('Extra Category Rentals');
      await setPlan(tenantId, 'STARTER');
      const extra = (count: number) => owner.post('/billing/extra-categories', { count });
      const allowance = async () =>
        (await owner.get('/categories/business-type-allowance').expect(200)).body.data;
      const blank = (name: string) =>
        owner.post('/categories', { name, inventoryModel: 'SERIALIZED' });

      // Starter includes one; the price of one more is the platform's, per month.
      expect(await allowance()).toMatchObject({
        limit: 1,
        included: 1,
        extras: 0,
        extraPrice: '299.00',
        interval: 'MONTHLY',
      });
      expect((await blank('Gowns')).status).toBe(201);
      expect((await blank('Cars')).status).toBe(409);

      // In the trial an extra applies at once and nothing is invoiced yet.
      const added = await extra(1);
      expect(added.status, JSON.stringify(added.body)).toBe(200);
      expect(added.body.data.subscription.extras.businessTypes).toBe(1);
      expect(added.body.data.limits.maxBusinessTypes).toBe(2);
      expect(await invoices(owner)).toHaveLength(0);
      expect((await blank('Cars')).status).toBe(201);
      expect((await blank('Courts')).status).toBe(409);

      // The first invoice carries the plan and the extra, each on its own line.
      await t.platform.subscription.update({ where: { tenantId }, data: periodJustEnded() });
      expect((await runCycle()).status).toBe(200);
      const [first] = await invoices(owner);
      expect(first!.lines.map((line) => line.amount)).toEqual(['999.00', '299.00']);
      expect(first!.lines[1]!.description).toContain('1 extra category');
      expect(first!.subtotal).toBe('1298.00');
      const paid = await admin.post(`/platform/invoices/${first!.id}/payments`, {
        amount: first!.total,
        method: 'BANK_TRANSFER',
        receivedAt: new Date().toISOString(),
        idempotencyKey: key(),
      });
      expect(paid.status).toBe(200);

      // On the paid subscription, two more are invoiced now for what is left of the period.
      const more = await extra(3);
      expect(more.status, JSON.stringify(more.body)).toBe(200);
      expect(more.body.data.limits.maxBusinessTypes).toBe(4);
      const [prorated] = await invoices(owner);
      expect(prorated!.status).toBe('OPEN');
      expect(prorated!.lines).toHaveLength(1);
      expect(prorated!.lines[0]!.description).toContain('2 extra categories');
      // Nearly the whole period is left, so nearly 2 × 299.00.
      expect(Number(prorated!.subtotal)).toBeGreaterThan(590);
      expect(Number(prorated!.subtotal)).toBeLessThanOrEqual(598);
      // Asking for the same number again changes and charges nothing.
      expect((await extra(3)).status).toBe(200);
      expect(await invoices(owner)).toHaveLength(2);

      // Fewer applies at once, without a refund, only if what is in use still fits.
      expect((await blank('Courts')).status).toBe(201);
      const tooFew = await extra(1);
      expect(tooFew.status).toBe(409);
      expect(tooFew.body.error.code).toBe('PLAN_LIMIT_REACHED');
      const reduced = await extra(2);
      expect(reduced.status).toBe(200);
      expect(reduced.body.data.limits.maxBusinessTypes).toBe(3);
      expect(await invoices(owner)).toHaveLength(2);

      // The next renewal bills the two that remain.
      await t.platform.invoice.updateMany({
        where: { tenantId, status: 'OPEN' },
        data: { dueAt: new Date(Date.now() + 30 * DAY) },
      });
      await t.platform.subscription.update({ where: { tenantId }, data: periodJustEnded() });
      expect((await runCycle()).status).toBe(200);
      const [renewal] = await invoices(owner);
      expect(renewal!.lines.map((line) => line.amount)).toEqual(['999.00', '598.00']);

      // Only someone who may manage billing can buy, and the count must be sensible.
      expect((await extra(-1)).status).toBe(422);
      expect((await extra(51)).status).toBe(422);
      const { browser: staff } = await inviteAndAccept(t, owner, 'STAFF');
      expect((await staff.post('/billing/extra-categories', { count: 9 })).status).toBe(403);
    });

    it('does not sell extra categories when no price is set, and an administrator can grant them', async () => {
      const { owner, tenantId } = await business('Unsold Extras Rentals');
      await setPlan(tenantId, 'STARTER');
      const settings = (await admin.get('/platform/settings').expect(200)).body.data;
      try {
        expect(
          (await admin.put('/platform/settings', { ...settings, extraCategoryPrice: null })).status,
        ).toBe(200);
        const refused = await owner.post('/billing/extra-categories', { count: 1 });
        expect(refused.status).toBe(409);
        expect(refused.body.error.message).toContain('Upgrade your plan');
        const allowance = (await owner.get('/categories/business-type-allowance')).body.data;
        expect(allowance).toMatchObject({ limit: 1, extraPrice: null });

        // An administrator can still grant some; with no price they are not billed.
        const granted = await admin.put(`/platform/tenants/${tenantId}/subscription`, {
          planId: plan('STARTER').id,
          interval: 'MONTHLY',
          extraUsers: 0,
          extraBranches: 0,
          extraStorageMb: 0,
          extraBusinessTypes: 2,
          trialEndsAt: null,
        });
        expect(granted.status, JSON.stringify(granted.body)).toBe(200);
        expect(granted.body.data.limits.maxBusinessTypes).toBe(3);
        await t.platform.subscription.update({ where: { tenantId }, data: periodJustEnded() });
        expect((await runCycle()).status).toBe(200);
        const [first] = await invoices(owner);
        expect(first!.lines.map((line) => line.amount)).toEqual(['999.00']);
      } finally {
        await admin.put('/platform/settings', settings).expect(200);
      }
    });

    it('refuses a plan that current usage does not fit', async () => {
      const { owner, tenantId } = await business('Too Big Rentals');
      await setPlan(tenantId, 'BASIC');
      expect((await owner.post('/branches', branch('SECOND'))).status).toBe(201);
      const refused = await changePlan(owner, 'STARTER');
      expect(refused.status).toBe(409);
      expect(refused.body.error.code).toBe('PLAN_LIMIT_REACHED');
    });

    it('refuses plans that are hidden or priced by agreement', async () => {
      const { owner } = await business('Picky Rentals');
      const created = await admin.post('/platform/plans', {
        key: `HIDDEN_${randomBytes(4).toString('hex').toUpperCase()}`,
        name: 'Hidden deal',
        description: '',
        currency: 'PHP',
        monthlyPrice: '1.00',
        annualPrice: null,
        trialDays: 0,
        maxUsers: null,
        maxBranches: null,
        maxStorageMb: null,
        maxBookingsPerMonth: null,
        maxBusinessTypes: null,
        features: [],
        isPublic: false,
        isActive: true,
        sortOrder: 900,
      });
      expect(created.status).toBe(201);
      const hidden: PlanInfo = created.body.data;
      const offered: PlanInfo[] = (await owner.get('/billing/plans').expect(200)).body.data;
      expect(offered.map((p) => p.key)).not.toContain(hidden.key);

      // The pricing page needs no session and shows the same public plans, never a hidden one.
      const listed: PlanInfo[] = (await new Browser(t).get('/public/plans').expect(200)).body.data;
      expect(listed.map((p) => p.key)).toEqual(
        expect.arrayContaining(['STARTER', 'BASIC', 'PROFESSIONAL']),
      );
      expect(listed.map((p) => p.key)).not.toContain(hidden.key);
      expect(listed.every((p) => p.isPublic && p.isActive)).toBe(true);

      const sneaky = await owner.post('/billing/change-plan', {
        planId: hidden.id,
        interval: 'MONTHLY',
      });
      expect(sneaky.status).toBe(404);
      // Once prices are final, a plan priced by agreement is arranged with the platform.
      const settings = (await admin.get('/platform/settings').expect(200)).body.data;
      try {
        await admin.put('/platform/settings', { ...settings, demoPrices: false }).expect(200);
        expect((await changePlan(owner, 'ENTERPRISE')).status).toBe(409);
        expect((await overview(owner)).subscription.plan.key).not.toBe('ENTERPRISE');
      } finally {
        await admin.put('/platform/settings', settings).expect(200);
      }

      // The key of a plan cannot be changed afterwards.
      await admin.put(`/platform/plans/${hidden.id}`, planBody(hidden)).expect(200);
      const rekeyed = await admin.put(`/platform/plans/${hidden.id}`, {
        ...planBody(hidden),
        key: 'SOMETHING_ELSE',
      });
      expect(rekeyed.status).toBe(422);
      // Retired, so the test plan does not linger among the plans on offer.
      await admin
        .put(`/platform/plans/${hidden.id}`, { ...planBody(hidden), isActive: false })
        .expect(200);
    });

    it('lets an owner take a plan priced by agreement while prices are demo prices, free', async () => {
      const settings = (await admin.get('/platform/settings').expect(200)).body.data;
      expect(settings.demoPrices).toBe(true);

      // In a trial: the trial carries on, on the new plan.
      const trial = await business('Demo Trial Rentals');
      const inTrial = await changePlan(trial.owner, 'ENTERPRISE');
      expect(inTrial.status, JSON.stringify(inTrial.body)).toBe(200);
      expect(inTrial.body.data.subscription).toMatchObject({
        status: 'TRIALING',
        plan: expect.objectContaining({ key: 'ENTERPRISE' }),
      });
      expect(await invoices(trial.owner)).toEqual([]);

      // In a paid period: it applies now, nothing new is invoiced, and the
      // unpaid invoice for the period it replaces is owed no longer.
      const paid = await business('Demo Paid Rentals');
      await setPlan(paid.tenantId, 'BASIC');
      await startPaidPeriod(paid.tenantId);
      expect((await changePlan(paid.owner, 'PROFESSIONAL')).status).toBe(200);
      const [owed] = await invoices(paid.owner);
      expect(owed).toMatchObject({ status: 'OPEN', subtotal: '3999.00' });

      const switched = await changePlan(paid.owner, 'ENTERPRISE');
      expect(switched.status, JSON.stringify(switched.body)).toBe(200);
      expect(switched.body.data.subscription).toMatchObject({
        status: 'ACTIVE',
        plan: expect.objectContaining({ key: 'ENTERPRISE' }),
      });
      expect(switched.body.data.outstandingBalance).toBe('0.00');
      const after = await invoices(paid.owner);
      expect(after).toHaveLength(1);
      expect(after[0]).toMatchObject({ id: owed!.id, status: 'VOID' });
      expect(switched.body.data.limits.maxBranches).toBeNull();
      expect((await changePlan(paid.owner, 'ENTERPRISE')).status).toBe(409);

      // Renewal on it issues nothing and keeps it active.
      await t.platform.subscription.update({
        where: { tenantId: paid.tenantId },
        data: {
          currentPeriodStart: new Date(Date.now() - 31 * DAY),
          currentPeriodEnd: new Date(Date.now() - 60_000),
        },
      });
      expect((await runCycle()).status).toBe(200);
      expect((await overview(paid.owner)).subscription).toMatchObject({
        status: 'ACTIVE',
        plan: expect.objectContaining({ key: 'ENTERPRISE' }),
      });
      expect(await invoices(paid.owner)).toHaveLength(1);
    });

    it('needs billing.manage', async () => {
      const { owner } = await business('Accountant Rentals');
      const accountant = await inviteAndAccept(t, owner, 'ACCOUNTANT'); // billing.read only
      await accountant.browser.get('/billing').expect(200);
      expect((await changePlan(accountant.browser, 'STARTER')).status).toBe(403);
      expect((await accountant.browser.post('/billing/cancel')).status).toBe(403);
    });
  });

  describe('invoices and payments', () => {
    async function withOpenInvoice(name: string) {
      const created = await business(name);
      await setPlan(created.tenantId, 'STARTER');
      await startPaidPeriod(created.tenantId);
      expect((await changePlan(created.owner, 'BASIC')).status).toBe(200);
      const [invoice] = await invoices(created.owner);
      return { ...created, invoice: invoice! };
    }
    const pay = (invoiceId: string, amount: string, idempotencyKey = key()) =>
      admin.post(`/platform/invoices/${invoiceId}/payments`, {
        amount,
        method: 'BANK_TRANSFER',
        reference: 'TEST-REF',
        receivedAt: new Date().toISOString(),
        idempotencyKey,
      });

    it('accepts partial payments and never more than the balance', async () => {
      const { owner, invoice } = await withOpenInvoice('Partial Payer Rentals');
      expect(invoice.total).toBe('1999.00');

      const partial = await pay(invoice.id, '999.50');
      expect(partial.status).toBe(200);
      expect(partial.body.data).toMatchObject({
        status: 'OPEN',
        amountPaid: '999.50',
        balance: '999.50',
      });

      const tooMuch = await pay(invoice.id, '999.51');
      expect(tooMuch.status).toBe(422);
      expect(tooMuch.body.error.details[0].path).toBe('amount');

      const rest = await pay(invoice.id, '999.50');
      expect(rest.body.data).toMatchObject({ status: 'PAID', balance: '0.00' });
      expect(rest.body.data.payments).toHaveLength(2);
      expect((await pay(invoice.id, '1.00')).status).toBe(409);
      expect((await overview(owner)).outstandingBalance).toBe('0.00');
    });

    it('records a retried payment once', async () => {
      const { invoice } = await withOpenInvoice('Retry Rentals');
      const idempotencyKey = key();
      const first = await pay(invoice.id, '500.00', idempotencyKey);
      const retry = await pay(invoice.id, '500.00', idempotencyKey);
      expect(first.status).toBe(200);
      expect(retry.status).toBe(200);
      expect(retry.body.data.amountPaid).toBe('500.00');
      expect(retry.body.data.payments).toHaveLength(1);
    });

    it('counts two simultaneous payments against one balance', async () => {
      const { invoice } = await withOpenInvoice('Double Pay Rentals');
      const results = await Promise.all([pay(invoice.id, '1999.00'), pay(invoice.id, '1999.00')]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      const stored = await t.platform.subscriptionPayment.findMany({
        where: { invoiceId: invoice.id },
      });
      expect(stored).toHaveLength(1);
    });

    it('voids only an unpaid open invoice', async () => {
      const paid = await withOpenInvoice('Void Paid Rentals');
      expect((await pay(paid.invoice.id, '1.00')).status).toBe(200);
      const refused = await admin.post(`/platform/invoices/${paid.invoice.id}/void`, {
        reason: 'Issued in error',
      });
      expect(refused.status).toBe(409);

      const unpaid = await withOpenInvoice('Void Unpaid Rentals');
      const voided = await admin.post(`/platform/invoices/${unpaid.invoice.id}/void`, {
        reason: 'Issued in error',
      });
      expect(voided.body.data).toMatchObject({ status: 'VOID', balance: '0.00' });
    });

    it('keeps invoice amounts and payments immutable in the database', async () => {
      const { invoice } = await withOpenInvoice('Immutable Rentals');
      expect((await pay(invoice.id, '10.00')).status).toBe(200);
      await expect(
        t.platform.invoice.update({ where: { id: invoice.id }, data: { total: 1 } }),
      ).rejects.toThrow();
      await expect(
        t.platform.subscriptionPayment.updateMany({
          where: { invoiceId: invoice.id },
          data: { amount: 1 },
        }),
      ).rejects.toThrow();
      await expect(
        t.platform.subscriptionPayment.deleteMany({ where: { invoiceId: invoice.id } }),
      ).rejects.toThrow();
    });
  });

  describe('the billing cycle', () => {
    it('ends a trial with an invoice, then past due, expired, and active again on payment', async () => {
      const { owner, email, tenantId } = await business('Lifecycle Rentals');
      await setPlan(tenantId, 'BASIC');

      // 1. The trial ends.
      const justNow = new Date(Date.now() - 1000);
      await t.platform.subscription.update({
        where: { tenantId },
        data: { ...periodJustEnded(), trialEndsAt: justNow },
      });
      t.mail.sent.length = 0;
      expect((await runCycle()).status).toBe(200);
      let billing = await overview(owner);
      // An unpaid trial does not carry on: the business is locked until the first invoice is paid.
      expect(billing.subscription.status).toBe('EXPIRED');
      expect(billing.subscription.trialEndsAt).not.toBeNull();
      expect((await owner.post('/branches', branch('TRIAL'))).status).toBe(402);
      const issued = await invoices(owner);
      expect(issued).toHaveLength(1);
      expect(issued[0]).toMatchObject({ status: 'OPEN', total: '1999.00', overdue: false });
      expect(t.mail.sent.filter((mail) => mail.to === email)).toHaveLength(1);

      // Running again changes nothing: no second invoice for the same period.
      expect((await runCycle()).status).toBe(200);
      expect(await invoices(owner)).toHaveLength(1);

      // Paying the first invoice ends the trial lock.
      const first = await admin.post(`/platform/invoices/${issued[0]!.id}/payments`, {
        amount: '1999.00',
        method: 'CASH',
        receivedAt: new Date().toISOString(),
        idempotencyKey: key(),
      });
      expect(first.status).toBe(200);
      billing = await overview(owner);
      expect(billing.subscription).toMatchObject({ status: 'ACTIVE', trialEndsAt: null });

      // The next period's invoice, for the rest of this walk-through.
      await t.platform.subscription.update({ where: { tenantId }, data: periodJustEnded() });
      await runCycle();
      const open = (await invoices(owner)).filter((invoice) => invoice.status === 'OPEN');
      expect(open).toHaveLength(1);

      // 2. The invoice passes its due date.
      const invoiceId = open[0]!.id;
      await t.platform.invoice.update({
        where: { id: invoiceId },
        data: { dueAt: new Date(Date.now() - DAY) },
      });
      await runCycle();
      expect((await owner.me()).body.data.subscriptionStatus).toBe('PAST_DUE');
      // Past due is a warning, not a lockout.
      expect((await owner.post('/branches', branch('GRACE'))).status).toBe(201);

      // 3. The grace period runs out.
      const settings = (await admin.get('/platform/settings').expect(200)).body.data;
      await t.platform.invoice.update({
        where: { id: invoiceId },
        data: { dueAt: new Date(Date.now() - (settings.gracePeriodDays + 1) * DAY) },
      });
      await runCycle();
      expect((await owner.me()).body.data.subscriptionStatus).toBe('EXPIRED');

      const blocked = await owner.post('/branches', branch('LATE'));
      expect(blocked.status).toBe(402);
      expect(blocked.body.error.code).toBe('SUBSCRIPTION_INACTIVE');
      expect((await owner.put('/business', {})).status).toBe(402);
      // Also on routes where the service, not a permission, decides who may act.
      expect((await owner.post('/documents/uploads', {})).status).toBe(402);
      // Reading still works, so the business can see what it owes.
      await owner.get('/branches').expect(200);
      expect((await invoices(owner))[0]!.overdue).toBe(true);

      // 4. Paying the overdue invoice restores the subscription.
      const paid = await admin.post(`/platform/invoices/${invoiceId}/payments`, {
        amount: '1999.00',
        method: 'CASH',
        receivedAt: new Date().toISOString(),
        idempotencyKey: key(),
      });
      expect(paid.status).toBe(200);
      billing = await overview(owner);
      expect(billing.subscription.status).toBe('ACTIVE');
      const holiday = { date: '2027-03-01', name: 'Back in business' };
      expect((await owner.post('/business/holidays', holiday)).status).toBe(201);
    });

    it('archives a trial left unpaid, and an administrator can restore it', async () => {
      const { owner, email, tenantId } = await business('Abandoned Trial Rentals');
      await setPlan(tenantId, 'BASIC');
      const settings = (await admin.get('/platform/settings').expect(200)).body.data;
      expect(settings.trialArchiveDays).toBe(1);

      // The trial ends: locked, not archived.
      await t.platform.subscription.update({
        where: { tenantId },
        data: { ...periodJustEnded(), trialEndsAt: new Date(Date.now() - 1000) },
      });
      t.mail.sent.length = 0;
      const ended = await runCycle();
      expect(ended.body.data.trialsEnded).toBeGreaterThanOrEqual(1);
      expect((await owner.me()).body.data.subscriptionStatus).toBe('EXPIRED');
      expect((await owner.post('/branches', branch('LOCKED'))).status).toBe(402);
      await owner.get('/branches').expect(200);
      expect((await detail(tenantId)).status).toBe('ACTIVE');
      // Running again the same day does not archive it.
      await runCycle();
      expect((await detail(tenantId)).status).toBe('ACTIVE');

      // A day later and still unpaid: archived.
      await t.platform.subscription.update({
        where: { tenantId },
        data: { trialEndsAt: new Date(Date.now() - DAY - 1000) },
      });
      const archived = await runCycle();
      expect(archived.body.data.trialsArchived).toBeGreaterThanOrEqual(1);
      expect((await detail(tenantId)).status).toBe('ARCHIVED');
      expect((await owner.me()).body.data.memberships).toEqual([]);
      const refusedLogin = await new Browser(t).login(email);
      expect(refusedLogin.status).toBe(403);
      // Nothing was deleted.
      expect(await t.platform.branch.count({ where: { tenantId } })).toBe(1);

      // An administrator restores it; it is still locked until the invoice is paid.
      const restored = await admin.post(`/platform/tenants/${tenantId}/restore`);
      expect(restored.status).toBe(200);
      expect(restored.body.data.status).toBe('ACTIVE');
      // Its days before archiving count again from the restore.
      await runCycle();
      expect((await detail(tenantId)).status).toBe('ACTIVE');
      const back = new Browser(t);
      expect((await back.login(email)).status).toBe(200);
      expect((await back.post('/branches', branch('STILL'))).status).toBe(402);
      const invoice = (await invoices(back))[0]!;
      const paid = await admin.post(`/platform/invoices/${invoice.id}/payments`, {
        amount: invoice.total,
        method: 'CASH',
        receivedAt: new Date().toISOString(),
        idempotencyKey: key(),
      });
      expect(paid.status).toBe(200);
      expect((await back.me()).body.data.subscriptionStatus).toBe('ACTIVE');
      expect((await back.post('/branches', branch('OPEN'))).status).toBe(201);
      await runCycle();
      expect((await detail(tenantId)).status).toBe('ACTIVE');
    });

    it('removes an unpaid trial for good once it has stayed archived long enough', async () => {
      const { owner, email, tenantId } = await business('Forgotten Trial Rentals');
      await setPlan(tenantId, 'BASIC');
      const settings = (await admin.get('/platform/settings').expect(200)).body.data;
      expect(settings.trialPurgeDays).toBe(30);

      // Trial ended unpaid and the day of grace passed: archived.
      await t.platform.subscription.update({
        where: { tenantId },
        data: { ...periodJustEnded(), trialEndsAt: new Date(Date.now() - 1000) },
      });
      await runCycle();
      await t.platform.subscription.update({
        where: { tenantId },
        data: { trialEndsAt: new Date(Date.now() - DAY - 1000) },
      });
      await runCycle();
      expect((await detail(tenantId)).status).toBe('ARCHIVED');
      expect((await owner.get('/billing/invoices')).status).not.toBe(200);

      // Archived for less than the set days: kept.
      await t.platform.tenant.update({
        where: { id: tenantId },
        data: { archivedAt: new Date(Date.now() - 29 * DAY) },
      });
      await runCycle();
      expect((await detail(tenantId)).status).toBe('ARCHIVED');

      // Past it: gone, with its invoice, its owner's account and all.
      await t.platform.tenant.update({
        where: { id: tenantId },
        data: { archivedAt: new Date(Date.now() - 31 * DAY) },
      });
      const purged = await runCycle();
      expect(purged.status).toBe(200);
      expect(purged.body.data.trialsPurged).toBeGreaterThanOrEqual(1);
      expect((await admin.get(`/platform/tenants/${tenantId}`)).status).toBe(404);
      expect(await t.platform.invoice.count({ where: { tenantId } })).toBe(0);
      expect(await t.platform.user.count({ where: { email } })).toBe(0);
      expect((await new Browser(t).login(email)).status).toBe(401);
      expect(await t.platform.tenantPurge.count({ where: { tenantId } })).toBe(1);
      // The file queue was worked through.
      expect(await t.platform.storageDeletion.count()).toBe(0);
    });

    it('lets a paid trial carry on, and a plan priced by agreement become active', async () => {
      const custom = await business('Agreed Price Rentals');
      await setPlan(custom.tenantId, 'ENTERPRISE');
      await t.platform.subscription.update({
        where: { tenantId: custom.tenantId },
        data: { ...periodJustEnded(), trialEndsAt: new Date(Date.now() - 1000) },
      });
      await runCycle();
      expect((await custom.owner.me()).body.data.subscriptionStatus).toBe('ACTIVE');
    });

    it('cancels at the period end when asked, and a new plan starts it again', async () => {
      const { owner, tenantId } = await business('Cancelling Rentals');
      await setPlan(tenantId, 'BASIC');
      await startPaidPeriod(tenantId);

      const cancelling = await owner.post('/billing/cancel');
      expect(cancelling.body.data.subscription.cancelAtPeriodEnd).toBe(true);
      expect((await owner.post('/billing/cancel')).status).toBe(409);
      const resumed = await owner.post('/billing/resume');
      expect(resumed.body.data.subscription.cancelAtPeriodEnd).toBe(false);
      await owner.post('/billing/cancel');

      await t.platform.subscription.update({
        where: { tenantId },
        data: periodJustEnded(),
      });
      await runCycle();
      expect((await owner.me()).body.data.subscriptionStatus).toBe('CANCELLED');
      expect(await invoices(owner)).toEqual([]);
      expect((await owner.post('/branches', branch('NOPE'))).status).toBe(402);

      const restarted = await changePlan(owner, 'STARTER');
      expect(restarted.status).toBe(200);
      expect(restarted.body.data.subscription).toMatchObject({
        status: 'ACTIVE',
        cancelAtPeriodEnd: false,
        plan: expect.objectContaining({ key: 'STARTER' }),
      });
      expect(await invoices(owner)).toHaveLength(1);
    });

    it('applies a scheduled downgrade at renewal only if usage still fits', async () => {
      const fits = await business('Downgrade Fits Rentals');
      const tooBig = await business('Downgrade Too Big Rentals');
      for (const { owner, tenantId } of [fits, tooBig]) {
        await setPlan(tenantId, 'BASIC');
        await startPaidPeriod(tenantId);
        const scheduled = await changePlan(owner, 'STARTER');
        expect(scheduled.body.data.subscription.pendingPlan.key).toBe('STARTER');
      }
      // After scheduling, one of them grows past what STARTER allows.
      expect((await tooBig.owner.post('/branches', branch('SECOND'))).status).toBe(201);
      await t.platform.subscription.updateMany({
        where: { tenantId: { in: [fits.tenantId, tooBig.tenantId] } },
        data: periodJustEnded(),
      });
      await runCycle();

      const small = await overview(fits.owner);
      expect(small.subscription.plan.key).toBe('STARTER');
      expect((await invoices(fits.owner))[0]!.total).toBe('999.00');
      const big = await overview(tooBig.owner);
      expect(big.subscription.plan.key).toBe('BASIC');
      expect(big.subscription.pendingPlan).toBeNull();
      expect((await invoices(tooBig.owner))[0]!.total).toBe('1999.00');
    });

    it('adds the platform tax rate to new invoices', async () => {
      const { owner, tenantId } = await business('Taxed Rentals');
      await setPlan(tenantId, 'STARTER');
      await startPaidPeriod(tenantId);
      const before = (await admin.get('/platform/settings').expect(200)).body.data;
      await admin.put('/platform/settings', { ...before, taxRate: '12' }).expect(200);
      try {
        expect((await changePlan(owner, 'BASIC')).status).toBe(200);
      } finally {
        await admin.put('/platform/settings', before).expect(200);
      }
      expect((await invoices(owner))[0]).toMatchObject({
        subtotal: '1999.00',
        taxRate: '12.00',
        tax: '239.88',
        total: '2238.88',
      });
    });
  });

  describe('suspending and archiving a business', () => {
    it('locks members out at once and lets them back in when reactivated', async () => {
      const { owner, email, tenantId } = await business('Suspended Rentals');
      t.mail.sent.length = 0;
      const short = await admin.post(`/platform/tenants/${tenantId}/suspend`, { reason: 'x' });
      expect(short.status).toBe(422);
      const suspended = await admin.post(`/platform/tenants/${tenantId}/suspend`, {
        reason: 'Unpaid invoices',
      });
      expect(suspended.body.data).toMatchObject({
        status: 'SUSPENDED',
        suspensionReason: 'Unpaid invoices',
      });
      expect(t.mail.sent.some((mail) => mail.to === email)).toBe(true);

      // The owner's existing session loses the business on its next request.
      const me: AuthContext = (await owner.me()).body.data;
      expect(me.tenant).toBeNull();
      expect(me.permissions).toEqual([]);
      expect(me.memberships[0]!.tenantStatus).toBe('SUSPENDED');
      expect((await owner.get('/members')).body.error.code).toBe('NO_TENANT_CONTEXT');
      expect((await owner.get('/billing')).status).toBe(403);
      expect((await owner.post('/auth/switch-tenant', { tenantId })).status).toBe(403);

      expect((await admin.post(`/platform/tenants/${tenantId}/reactivate`)).status).toBe(200);
      expect((await owner.me()).body.data.tenant.id).toBe(tenantId);
      await owner.get('/members').expect(200);
    });

    it('archives until an administrator restores it', async () => {
      const { owner, email, tenantId } = await business('Archived Rentals');
      const archived = await admin.post(`/platform/tenants/${tenantId}/archive`);
      expect(archived.body.data).toMatchObject({
        status: 'ARCHIVED',
        subscriptionStatus: 'CANCELLED',
      });
      expect((await owner.me()).body.data.memberships).toEqual([]);
      expect((await admin.post(`/platform/tenants/${tenantId}/reactivate`)).status).toBe(409);

      const again = new Browser(t);
      const login = await again.login(email);
      expect(login.status).toBe(403);
      expect(login.body.error.code).toBe('TENANT_UNAVAILABLE');

      const restored = await admin.post(`/platform/tenants/${tenantId}/restore`);
      expect(restored.body.data.status).toBe('ACTIVE');
      expect((await admin.post(`/platform/tenants/${tenantId}/restore`)).status).toBe(409);
      expect((await new Browser(t).login(email)).status).toBe(200);
    });
  });

  describe('tenant isolation of the new tables', () => {
    it('shows a business only its own subscription, invoices, branches, and holidays', async () => {
      const a = await business('Billing Isolation A');
      const b = await business('Billing Isolation B');
      const holiday = await b.owner.post('/business/holidays', {
        date: '2027-06-12',
        name: 'B only',
      });
      expect(holiday.status).toBe(201);
      await setPlan(b.tenantId, 'STARTER');
      await startPaidPeriod(b.tenantId);
      expect((await changePlan(b.owner, 'BASIC')).status).toBe(200);
      const bBranch: BranchInfo = (await b.owner.get('/branches').expect(200)).body.data[0];

      expect(await invoices(a.owner)).toEqual([]);
      expect((await a.owner.get('/business/holidays').expect(200)).body.data).toEqual([]);
      expect((await a.owner.put(`/branches/${bBranch.id}`, branch('STOLEN'))).status).toBe(404);
      const deactivate = await a.owner.patch(`/branches/${bBranch.id}/status`, {
        status: 'INACTIVE',
      });
      expect(deactivate.status).toBe(404);
      expect((await a.owner.post(`/branches/${bBranch.id}/default`)).status).toBe(404);
      expect((await a.owner.delete(`/business/holidays/${holiday.body.data.id}`)).status).toBe(404);

      // Straight at the database, as the application's own role, inside A's context.
      const seen = await t.appDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${a.tenantId}, true)`;
        return {
          subscriptions: await tx.subscription.findMany({ select: { tenantId: true } }),
          invoices: await tx.invoice.count(),
          payments: await tx.subscriptionPayment.count(),
          branches: await tx.branch.findMany({ select: { tenantId: true } }),
          holidays: await tx.holiday.count(),
          settings: await tx.businessSettings.findMany({ select: { tenantId: true } }),
        };
      });
      expect(seen.subscriptions).toEqual([{ tenantId: a.tenantId }]);
      expect(seen.invoices).toBe(0);
      expect(seen.payments).toBe(0);
      expect(seen.branches).toEqual([{ tenantId: a.tenantId }]);
      expect(seen.holidays).toBe(0);
      expect(seen.settings).toEqual([{ tenantId: a.tenantId }]);
    });

    it('does not let the application role change billing or its own status', async () => {
      const { tenantId } = await business('Self Upgrade Rentals');
      type Tx = Parameters<Parameters<typeof t.appDb.$transaction>[0]>[0];
      const asTenant = <T>(work: (tx: Tx) => Promise<T>) =>
        t.appDb.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
          return work(tx);
        });

      await expect(
        asTenant((tx) =>
          tx.subscription.update({ where: { tenantId }, data: { planId: plan('ENTERPRISE').id } }),
        ),
      ).rejects.toThrow();
      await expect(
        asTenant((tx) => tx.subscription.update({ where: { tenantId }, data: { extraUsers: 9 } })),
      ).rejects.toThrow();
      await expect(
        asTenant((tx) => tx.subscriptionPlan.updateMany({ data: { maxUsers: null } })),
      ).rejects.toThrow();
      await expect(
        asTenant((tx) => tx.tenant.update({ where: { id: tenantId }, data: { status: 'ACTIVE' } })),
      ).rejects.toThrow();
      await expect(asTenant((tx) => tx.platformSetting.findMany())).rejects.toThrow();
      await expect(
        asTenant((tx) => tx.$queryRaw`SELECT nextval('invoice_number_seq')::text`),
      ).rejects.toThrow();
      // What it is allowed to change: the business's own name.
      await asTenant((tx) =>
        tx.tenant.update({ where: { id: tenantId }, data: { name: 'Renamed By Tenant' } }),
      );
    });
  });
});

/** The request body that would save a plan unchanged. */
function planBody(plan: PlanInfo) {
  return {
    key: plan.key,
    name: plan.name,
    description: plan.description,
    currency: plan.currency,
    monthlyPrice: plan.monthlyPrice,
    annualPrice: plan.annualPrice,
    trialDays: plan.trialDays,
    maxUsers: plan.limits.maxUsers,
    maxBranches: plan.limits.maxBranches,
    maxStorageMb: plan.limits.maxStorageMb,
    maxBookingsPerMonth: plan.limits.maxBookingsPerMonth,
    maxBusinessTypes: plan.limits.maxBusinessTypes,
    features: plan.features,
    isPublic: plan.isPublic,
    isActive: plan.isActive,
    sortOrder: plan.sortOrder,
  };
}
