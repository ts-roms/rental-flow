import { apiEnvSchema, loadRootEnvFile, parseEnv } from '@rentflow/config/env';
import { DEV_PRIVATE_KEY } from '@rentflow/licensing/dev-key';
import { generateSigningKeyPair, signLicence } from '@rentflow/licensing/sign';
import { DEV_KEY_ID, type LicencePayload } from '@rentflow/licensing';
import type { AuthContext, BillingOverview, FeatureKey, LicenceStatus } from '@rentflow/types';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ENV, type ApiEnv } from '../src/common/config/config.module.js';
import { PasswordService } from '../src/common/security/password.service.js';
import { IdentityRepository } from '../src/modules/auth/infrastructure/identity.repository.js';
import { LicenceService } from '../src/modules/licence/application/licence.service.js';
import { Browser, PASSWORD, bootTestApp, uniqueEmail, type TestApp } from './harness.js';

const DAY = 24 * 60 * 60 * 1000;
const LICENCE_KEYS = ['licence', 'licence.clock'];
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const branch = (code: string) => ({ code, name: `Branch ${code}` });

let serial = 0;
function payload(overrides: Partial<LicencePayload> = {}): LicencePayload {
  serial += 1;
  return {
    v: 1,
    id: `00000000-0000-4000-8000-${String(serial).padStart(12, '0')}`,
    kid: DEV_KEY_ID,
    customer: { name: 'Integration Test Rentals', reference: 'IT-1' },
    edition: 'Test',
    issuedAt: inDays(-60),
    expiresAt: inDays(365),
    graceDays: 14,
    features: ['maintenance', 'custom_roles'],
    limits: {
      maxUsers: 2,
      maxBranches: 2,
      maxStorageMb: null,
      maxBookingsPerMonth: null,
      maxBusinessTypes: null,
    },
    ...overrides,
  };
}
const issue = (overrides: Partial<LicencePayload> = {}) =>
  signLicence(payload(overrides), DEV_PRIVATE_KEY);

function environment(mode: ApiEnv['DEPLOYMENT_MODE']): ApiEnv {
  loadRootEnvFile();
  return { ...parseEnv(apiEnvSchema), DEPLOYMENT_MODE: mode };
}

async function createAdmin(t: TestApp): Promise<Browser> {
  const email = uniqueEmail('licence-admin');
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
  const admin = new Browser(t);
  expect((await admin.login(email)).status).toBe(200);
  return admin;
}

describe('on-premises mode: the licence decides', () => {
  let t: TestApp;
  let licence: LicenceService;
  let admin: Browser;
  let owner: Browser;
  let tenantId: string;

  const context = async (browser: Browser): Promise<AuthContext> =>
    (await browser.me()).body.data as AuthContext;
  const status = async (): Promise<LicenceStatus> =>
    (await admin.get('/platform/licence').expect(200)).body.data as LicenceStatus;
  const install = (text: string) => admin.post('/platform/licence', { licence: text });
  /** Puts a licence in the store as it is, the way an old installation would hold one. */
  async function store(token: string): Promise<void> {
    await t.platform.platformSetting.upsert({
      where: { key: 'licence' },
      create: { key: 'licence', value: { token, installedAt: inDays(-30), installedBy: 'server' } },
      update: { value: { token, installedAt: inDays(-30), installedBy: 'server' } },
    });
    await licence.refresh();
  }
  async function clearStore(): Promise<void> {
    await t.platform.platformSetting.deleteMany({ where: { key: { in: LICENCE_KEYS } } });
    await licence.refresh();
  }

  beforeAll(async () => {
    t = await bootTestApp((builder) =>
      builder.overrideProvider(ENV).useValue(environment('onprem')),
    );
    licence = t.app.get(LicenceService);
    await clearStore();
    admin = await createAdmin(t);

    // Sign-up is closed on-premises, so the business comes from the server
    // side, as the first-run command creates it.
    const email = uniqueEmail('onprem-owner');
    const created = await t.app.get(IdentityRepository).registerTenantOwner(
      {
        businessName: 'On-Prem Rentals',
        slug: `onprem-${Date.now().toString(36)}`,
        currency: 'PHP',
        timezone: 'Asia/Manila',
        email,
        firstName: 'Olivia',
        lastName: 'Owner',
        passwordHash: await t.app.get(PasswordService).hash(PASSWORD),
      },
      {},
    );
    tenantId = created.tenantId;
    await t.platform.user.update({
      where: { id: created.user.id },
      data: { emailVerifiedAt: new Date() },
    });
    // A later test signs the owner in on a second browser to show sign-in still
    // works; the first must stay signed in for the tests after it.
    await t.platform.businessSettings.upsert({
      where: { tenantId },
      create: { tenantId, singleSession: false },
      update: { singleSession: false },
    });
    owner = new Browser(t);
    expect((await owner.login(email)).status).toBe(200);
  });

  afterAll(async () => {
    // The development database is shared: leave no licence behind.
    await t.platform.platformSetting.deleteMany({ where: { key: { in: LICENCE_KEYS } } });
    await t.close();
  });

  beforeEach(() => t.resetRateLimits());

  describe('what belongs to the hosted service is switched off', () => {
    it('refuses to sign up a new business', async () => {
      const response = await new Browser(t).post('/auth/register', {
        businessName: 'Second Business',
        firstName: 'Sam',
        lastName: 'Second',
        email: uniqueEmail('second'),
        password: PASSWORD,
      });
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('NOT_AVAILABLE_ON_PREMISES');
    });

    it('has no public price list', async () => {
      const response = await new Browser(t).get('/public/plans');
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('NOT_AVAILABLE_ON_PREMISES');
    });

    it('has no plans, invoices, approvals or billing cycle for the administrator', async () => {
      const id = '00000000-0000-4000-8000-000000000000';
      const responses = await Promise.all([
        admin.get('/platform/plans'),
        admin.get('/platform/invoices'),
        admin.post('/platform/billing/run-cycle'),
        admin.post(`/platform/tenants/${tenantId}/approve`),
        admin.put(`/platform/tenants/${tenantId}/subscription`, {}),
        admin.post(`/platform/invoices/${id}/void`, {}),
      ]);
      for (const response of responses) {
        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe('NOT_AVAILABLE_ON_PREMISES');
      }
    });

    it('has no plan changes or invoices for the business', async () => {
      const responses = await Promise.all([
        owner.get('/billing/plans'),
        owner.get('/billing/invoices'),
        owner.post('/billing/change-plan', {}),
        owner.post('/billing/cancel'),
        owner.post('/billing/resume'),
      ]);
      for (const response of responses) {
        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe('NOT_AVAILABLE_ON_PREMISES');
      }
    });

    it('still lets the administrator see the business', async () => {
      await admin.get(`/platform/tenants/${tenantId}`).expect(200);
      await admin.get('/platform/audit-logs').expect(200);
    });
  });

  describe('the licence page is for the platform administrator only', () => {
    it('refuses the business owner and the anonymous', async () => {
      expect((await owner.get('/platform/licence')).status).toBe(403);
      expect((await owner.post('/platform/licence', { licence: issue() })).status).toBe(403);
      expect((await new Browser(t).get('/platform/licence')).status).toBe(401);
      expect((await new Browser(t).post('/platform/licence', { licence: issue() })).status).toBe(
        401,
      );
      expect((await status()).state).toBe('MISSING');
    });
  });

  describe('without a licence', () => {
    it('reports the installation as unlicensed and read-only', async () => {
      const current = await status();
      expect(current).toMatchObject({ state: 'MISSING', readOnly: true, licence: null });
      const me = await context(owner);
      expect(me.deployment).toMatchObject({
        mode: 'onprem',
        licence: { state: 'MISSING', readOnly: true },
      });
      expect(me.features).toEqual([]);
      expect(me.subscriptionStatus).toBe('EXPIRED');
    });

    it('lets the business read but not change anything', async () => {
      await owner.get('/branches').expect(200);
      const refused = await owner.post('/branches', branch('NOLIC'));
      expect(refused.status).toBe(402);
      expect(refused.body.error.code).toBe('SUBSCRIPTION_INACTIVE');
      expect(refused.body.error.message).toMatch(/licence/);
      // The trial subscription row every business gets counts for nothing here.
      expect((await owner.get('/maintenance/overview')).status).toBe(403);
    });
  });

  describe('installing a licence', () => {
    it.each([
      ['text that is not a licence', () => 'not a licence at all'],
      [
        'a licence altered after signing',
        () => {
          const [prefix, body, signature] = issue().split('.') as [string, string, string];
          const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
          parsed.limits.maxUsers = null;
          parsed.features.push('ai_assistant');
          return `${prefix}.${Buffer.from(JSON.stringify(parsed)).toString('base64url')}.${signature}`;
        },
      ],
      [
        'a licence signed by someone else under the trusted key id',
        () => signLicence(payload(), generateSigningKeyPair().privateKeyPem),
      ],
      [
        'a licence signed by an unknown key',
        () => signLicence(payload({ kid: 'stranger' }), generateSigningKeyPair().privateKeyPem),
      ],
      [
        'a licence that has already run out',
        () => issue({ issuedAt: inDays(-400), expiresAt: inDays(-30), graceDays: 14 }),
      ],
      ['a licence that has not started', () => issue({ notBefore: inDays(5) })],
    ])('rejects %s and changes nothing', async (_label, make) => {
      const response = await install(make());
      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe('LICENCE_REJECTED');
      expect((await status()).state).toBe('MISSING');
    });

    it('accepts a valid licence, reports it, and records who installed it', async () => {
      const response = await install(issue());
      expect(response.status).toBe(200);
      const current = response.body.data as LicenceStatus;
      expect(current).toMatchObject({
        state: 'VALID',
        readOnly: false,
        installedBy: admin.context!.user.email,
        licence: {
          customer: 'Integration Test Rentals',
          reference: 'IT-1',
          edition: 'Test',
          features: ['custom_roles', 'maintenance'],
          limits: {
            maxUsers: 2,
            maxBranches: 2,
            maxStorageMb: null,
            maxBookingsPerMonth: null,
            maxBusinessTypes: null,
          },
        },
      });
      expect(current.usage).not.toBeNull();

      const entry = await t.platform.auditLog.findFirst({
        where: { action: 'platform.licence_installed', actorUserId: admin.context!.user.id },
        orderBy: { createdAt: 'desc' },
      });
      expect(entry?.metadata).toMatchObject({ customer: 'Integration Test Rentals', via: 'web' });
      // The response never echoes the licence text or anything about keys.
      expect(JSON.stringify(response.body)).not.toContain('RENTFLOW-LICENCE');
    });
  });

  describe('features follow the licence, not the plan', () => {
    it('unlocks what the licence lists and nothing else', async () => {
      // The business sits on the default trial plan, which includes the AI
      // assistant and not... whatever it includes, the licence decides.
      const plan = await t.platform.subscription.findUniqueOrThrow({
        where: { tenantId },
        select: { plan: { select: { features: true } } },
      });
      expect(plan.plan.features).toContain('ai_assistant');

      const me = await context(owner);
      expect([...me.features].sort()).toEqual(['custom_roles', 'maintenance']);
      expect(me.subscriptionStatus).toBe('ACTIVE');
      expect(me.deployment.licence).toMatchObject({ state: 'VALID', readOnly: false });

      await owner.get('/maintenance/overview').expect(200);
      const refused = await owner.get('/ai/status');
      expect(refused.status).toBe(403);
      expect(refused.body.error.code).toBe('FEATURE_NOT_IN_PLAN');
      expect(refused.body.error.message).toMatch(/licence/);
    });

    it('follows a new licence at once', async () => {
      const features: FeatureKey[] = ['ai_assistant'];
      expect((await install(issue({ features }))).status).toBe(200);
      await owner.get('/ai/status').expect(200);
      expect((await owner.get('/maintenance/overview')).status).toBe(403);
      expect((await install(issue())).status).toBe(200);
      await owner.get('/maintenance/overview').expect(200);
    });

    it('ignores the state of the subscription row', async () => {
      await t.platform.subscription.update({ where: { tenantId }, data: { status: 'EXPIRED' } });
      const created = await owner.post('/branches', branch('SECOND'));
      expect(created.status).toBe(201);
      expect((await context(owner)).subscriptionStatus).toBe('ACTIVE');
    });
  });

  describe('limits follow the licence', () => {
    it('refuses a branch beyond the licensed number', async () => {
      // The default branch and SECOND make two, which is the licence's limit.
      const refused = await owner.post('/branches', branch('THIRD'));
      expect(refused.status).toBe(409);
      expect(refused.body.error.code).toBe('PLAN_LIMIT_REACHED');
      expect(refused.body.error.message).toMatch(/Your licence allows 2 active branches/);
    });

    it('refuses a user beyond the licensed number', async () => {
      const roles = (await owner.get('/roles').expect(200)).body.data as {
        id: string;
        key: string;
      }[];
      const roleId = roles.find((role) => role.key === 'STAFF')!.id;
      const invite = () => owner.post('/invitations', { email: uniqueEmail('seat'), roleId });
      expect((await invite()).status).toBe(201);
      const refused = await invite();
      expect(refused.status).toBe(409);
      expect(refused.body.error.code).toBe('PLAN_LIMIT_REACHED');
      expect(refused.body.error.message).toMatch(/licence/);
    });

    it('shows the licensed limits and usage to the business', async () => {
      const overview = (await owner.get('/billing').expect(200)).body.data as BillingOverview;
      expect(overview.limits).toMatchObject({ maxUsers: 2, maxBranches: 2, maxStorageMb: null });
      expect(overview.usage).toMatchObject({ users: 2, branches: 2 });
      // The administrator's page reports the installation's one business. The
      // development database these tests share holds many, so only its shape
      // is checked here.
      const current = await status();
      expect(current.business).not.toBeNull();
      expect(current.usage).toMatchObject({
        users: expect.any(Number),
        branches: expect.any(Number),
      });
    });

    it('raises the limit when a larger licence is installed', async () => {
      const larger = issue({
        limits: {
          maxUsers: 5,
          maxBranches: 3,
          maxStorageMb: null,
          maxBookingsPerMonth: null,
          maxBusinessTypes: null,
        },
      });
      expect((await install(larger)).status).toBe(200);
      expect((await owner.post('/branches', branch('THIRD'))).status).toBe(201);
      expect((await owner.post('/branches', branch('FOURTH'))).status).toBe(409);
    });
  });

  describe('expiry is enforced by the API', () => {
    it('warns in the last 30 days and keeps working', async () => {
      await store(issue({ expiresAt: inDays(10) }));
      const me = await context(owner);
      expect(me.deployment.licence).toMatchObject({
        state: 'EXPIRING',
        readOnly: false,
        daysRemaining: 10,
      });
      expect(
        (await owner.post('/business/holidays', { date: '2031-01-01', name: 'New Year' })).status,
      ).toBe(201);
    });

    it('keeps working during the grace period, with a warning', async () => {
      await store(issue({ issuedAt: inDays(-400), expiresAt: inDays(-3), graceDays: 14 }));
      const me = await context(owner);
      expect(me.deployment.licence).toMatchObject({
        state: 'GRACE',
        readOnly: false,
        graceDaysRemaining: 11,
      });
      expect(me.subscriptionStatus).toBe('ACTIVE');
      expect(
        (await owner.post('/business/holidays', { date: '2031-01-02', name: 'Grace' })).status,
      ).toBe(201);
      expect((await status()).message).toMatch(/keeps working for 11 days more/);
    });

    it('becomes read-only when the grace period ends', async () => {
      await store(issue({ issuedAt: inDays(-400), expiresAt: inDays(-20), graceDays: 14 }));
      const me = await context(owner);
      expect(me.deployment.licence).toMatchObject({ state: 'EXPIRED', readOnly: true });
      expect(me.subscriptionStatus).toBe('EXPIRED');

      const refused = await owner.post('/business/holidays', {
        date: '2031-01-03',
        name: 'Too late',
      });
      expect(refused.status).toBe(402);
      expect(refused.body.error.message).toMatch(/licence/);
      // Reading still works, including what the licence had unlocked.
      await owner.get('/branches').expect(200);
      await owner.get('/business/holidays').expect(200);
      await owner.get('/maintenance/overview').expect(200);
      // Signing in still works.
      const again = new Browser(t);
      expect((await again.login(owner.context!.user.email)).status).toBe(200);
    });

    it('is read-only at once when the licence carries no grace period', async () => {
      await store(issue({ issuedAt: inDays(-400), expiresAt: inDays(-1), graceDays: 0 }));
      expect((await context(owner)).deployment.licence).toMatchObject({
        state: 'EXPIRED',
        readOnly: true,
      });
    });

    it('works again as soon as a current licence is installed', async () => {
      expect((await install(issue())).status).toBe(200);
      expect(
        (await owner.post('/business/holidays', { date: '2031-01-04', name: 'Back' })).status,
      ).toBe(201);
    });

    it('does not come back to life when the server clock is set back', async () => {
      // The installation has already seen a time after this licence's grace
      // period; a clock that now reads earlier must not undo that.
      await store(issue({ expiresAt: inDays(30), graceDays: 0 }));
      await t.platform.platformSetting.upsert({
        where: { key: 'licence.clock' },
        create: { key: 'licence.clock', value: { highWater: inDays(40) } },
        update: { value: { highWater: inDays(40) } },
      });
      await licence.refresh();
      const current = await status();
      expect(current).toMatchObject({ state: 'EXPIRED', readOnly: true, clockBehind: true });
      expect(
        (await owner.post('/business/holidays', { date: '2031-01-05', name: 'Rewind' })).status,
      ).toBe(402);
      await t.platform.platformSetting.delete({ where: { key: 'licence.clock' } });
      await licence.refresh();
      expect((await status()).state).toBe('EXPIRING');
    });
  });

  describe('a licence edited in the database', () => {
    it('stops verifying and grants nothing', async () => {
      const [prefix, body, signature] = issue().split('.') as [string, string, string];
      const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
      parsed.expiresAt = inDays(36500);
      parsed.limits = {
        maxUsers: null,
        maxBranches: null,
        maxStorageMb: null,
        maxBookingsPerMonth: null,
      };
      await store(
        `${prefix}.${Buffer.from(JSON.stringify(parsed)).toString('base64url')}.${signature}`,
      );
      const current = await status();
      expect(current).toMatchObject({ state: 'INVALID', readOnly: true, licence: null });
      const me = await context(owner);
      expect(me.features).toEqual([]);
      expect(
        (await owner.post('/business/holidays', { date: '2031-01-06', name: 'Forged' })).status,
      ).toBe(402);
      expect((await install(issue())).status).toBe(200);
    });
  });
});

describe('cloud mode: unchanged by licensing', () => {
  let t: TestApp;
  let admin: Browser;

  beforeAll(async () => {
    t = await bootTestApp((builder) =>
      builder.overrideProvider(ENV).useValue(environment('cloud')),
    );
    admin = await createAdmin(t);
  });

  afterAll(async () => {
    await t.platform.platformSetting.deleteMany({ where: { key: { in: LICENCE_KEYS } } });
    await t.close();
  });

  beforeEach(() => t.resetRateLimits());

  it('has no licence routes', async () => {
    const read = await admin.get('/platform/licence');
    expect(read.status).toBe(404);
    expect(read.body.error.code).toBe('ON_PREMISES_ONLY');
    const write = await admin.post('/platform/licence', { licence: issue() });
    expect(write.status).toBe(404);
    expect(await t.platform.platformSetting.count({ where: { key: 'licence' } })).toBe(0);
  });

  it('signs businesses up and entitles them by their plan, whatever a licence row says', async () => {
    // A licence left in the database, for example by a restored backup, must
    // have no effect on the hosted service.
    await t.platform.platformSetting.create({
      data: {
        key: 'licence',
        value: { token: issue({ features: [] }), installedAt: inDays(0), installedBy: 'server' },
      },
    });

    const owner = new Browser(t);
    const { context } = await owner.register('Cloud Rentals');
    expect(context.deployment).toEqual({ mode: 'cloud', licence: null });
    expect(context.subscriptionStatus).toBe('TRIALING');

    const subscription = await t.platform.subscription.findUniqueOrThrow({
      where: { tenantId: context.tenant!.id },
      select: { plan: { select: { features: true, maxBranches: true } } },
    });
    expect([...context.features].sort()).toEqual(
      [...(subscription.plan.features as string[])].sort(),
    );
    const overview = (await owner.get('/billing').expect(200)).body.data as BillingOverview;
    expect(overview.limits.maxBranches).toBe(subscription.plan.maxBranches);

    // Everything the hosted service offers is still there.
    await owner.get('/billing/plans').expect(200);
    await owner.get('/billing/invoices').expect(200);
    await new Browser(t).get('/public/plans').expect(200);
    await admin.get('/platform/plans').expect(200);
    await admin.get('/platform/invoices').expect(200);
  });

  it('words a limit by the plan', async () => {
    const owner = new Browser(t);
    const { context } = await owner.register('Starter Rentals');
    const starter = await t.platform.subscriptionPlan.findUniqueOrThrow({
      where: { key: 'STARTER' },
    });
    await t.platform.subscription.update({
      where: { tenantId: context.tenant!.id },
      data: { planId: starter.id },
    });
    const refused = await owner.post('/branches', branch('SECOND'));
    expect(refused.status).toBe(409);
    expect(refused.body.error.message).toBe(
      'Your Starter plan allows 1 active branch. Upgrade the plan or deactivate a branch first.',
    );
  });
});
