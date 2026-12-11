import { randomUUID } from 'node:crypto';
import type { BranchInfo, CustomerInfo } from '@rentflow/types';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Browser, bootTestApp, inviteAndAccept, type TestApp } from './harness.js';

interface Route {
  method: string;
  path: string;
}

/**
 * Routes anyone may call without signing in. Everything else must refuse.
 * A new public route has to be added here on purpose.
 */
const PUBLIC = [
  /^\/health\/(live|ready)$/,
  /^\/api\/v1\/auth\/(register|login|refresh|logout|verify-email|forgot-password|reset-password)$/,
  /^\/api\/v1\/auth\/invitations\/(:token|accept)$/,
  /^\/api\/v1\/webhooks\/payments\/:provider$/,
  /^\/api\/v1\/store-domains\/resolve$/,
  /^\/api\/v1\/public\/plans(\/notice)?$/,
  // The kinds of rental business the sign-up form offers: names and descriptions only.
  /^\/api\/v1\/public\/business-types$/,
  // Says only whether this is the hosted service or a self-hosted installation.
  /^\/api\/v1\/deployment$/,
  /^\/api\/v1\/store\/:slug(\/.*)?$/,
];

/** Things people type that a careless query or page would run. */
const HOSTILE = [
  `' OR '1'='1`,
  `'; DROP TABLE bookings; --`,
  `") OR 1=1 --`,
  `%' UNION SELECT password_hash FROM users --`,
  `<script>alert(1)</script>`,
  `\${7*7}`,
  `../../etc/passwd`,
];

describe('Security', () => {
  let t: TestApp;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    t = await bootTestApp();
    http = request(t.app.getHttpServer());
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.resetRateLimits();
  });

  /** Every route the application registered, read from the router itself. */
  function routes(): Route[] {
    const instance = t.app.getHttpAdapter().getInstance() as {
      router?: { stack: Layer[] };
      _router?: { stack: Layer[] };
    };
    interface Layer {
      route?: { path: string | string[]; methods: Record<string, boolean> };
    }
    const stack = (instance.router ?? instance._router)?.stack ?? [];
    const found: Route[] = [];
    for (const layer of stack) {
      if (!layer.route) continue;
      const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
      for (const path of paths) {
        for (const method of Object.keys(layer.route.methods)) {
          if (method === '_all') continue;
          found.push({ method: method.toUpperCase(), path });
        }
      }
    }
    return found;
  }

  const fill = (path: string) =>
    path.replace(/:slug/g, 'no-such-business').replace(/:[A-Za-z]+/g, () => randomUUID());

  // -------------------------------------------------------------------------
  describe('every route', () => {
    it('refuses a caller who is not signed in, unless it is on the public list', async () => {
      const all = routes();
      // The router must really have been read: the application has some 300 routes.
      expect(all.length).toBeGreaterThan(250);

      const open: string[] = [];
      for (const route of all) {
        if (PUBLIC.some((allowed) => allowed.test(route.path))) continue;
        const method = route.method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
        if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
        const response = await http[method](fill(route.path)).send(
          method === 'get' ? undefined : {},
        );
        // A route that does not exist in this deployment mode refuses everyone,
        // signed in or not, before it looks at who is asking.
        const switchedOff =
          response.status === 404 &&
          ['ON_PREMISES_ONLY', 'NOT_AVAILABLE_ON_PREMISES'].includes(response.body?.error?.code);
        if (response.status !== 401 && !switchedOff) {
          open.push(`${route.method} ${route.path} → ${response.status}`);
        }
      }
      expect(open).toEqual([]);
    });

    it('refuses a forged or tampered session cookie', async () => {
      const owner = new Browser(t);
      await owner.register('Forged Cookie Rentals');
      for (const cookie of [
        'rf_access=not-a-token',
        'rf_access=eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.',
        `rf_access=${'a'.repeat(4000)}`,
      ]) {
        const response = await http.get('/api/v1/branches').set('Cookie', cookie);
        expect(response.status, cookie.slice(0, 40)).toBe(401);
      }
    });
  });

  // -------------------------------------------------------------------------
  describe('responses', () => {
    it('carry the protective headers and do not name the framework', async () => {
      const response = await http.get('/health/live');
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['x-frame-options']).toBeDefined();
      expect(response.headers['referrer-policy']).toBeDefined();
      expect(response.headers['x-powered-by']).toBeUndefined();
      expect(response.headers['x-request-id']).toMatch(/[0-9a-f-]{36}/);
    });

    it('allow cross-origin reads only from the configured site', async () => {
      const allowed = await http.get('/health/live').set('Origin', 'http://localhost:3000');
      expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3000');
      expect(allowed.headers['access-control-allow-credentials']).toBe('true');
      const stranger = await http.get('/health/live').set('Origin', 'https://evil.example');
      expect(stranger.headers['access-control-allow-origin']).toBeUndefined();
      // And a state-changing request from elsewhere is refused outright.
      const forged = await http
        .post('/api/v1/auth/login')
        .set('Origin', 'https://evil.example')
        .send({ email: 'someone@example.test', password: 'x' });
      expect([forged.status, forged.body.error.code]).toEqual([403, 'ORIGIN_NOT_ALLOWED']);
    });

    it('fail without leaking internals', async () => {
      const cases = [
        await http.get('/api/v1/no-such-route'),
        await http
          .post('/api/v1/auth/login')
          .set('Content-Type', 'application/json')
          .send('{"email": '),
        await http
          .post('/api/v1/auth/login')
          .send({ email: 'x'.repeat(200 * 1024), password: 'x' }),
      ];
      expect(cases.map((response) => response.status)).toEqual([404, 400, 413]);
      for (const response of cases) {
        expect(response.headers['content-type']).toContain('application/json');
        expect(response.body.error.code).toEqual(expect.any(String));
        const text = JSON.stringify(response.body);
        expect(text).not.toMatch(/node_modules|\.ts:\d+|\.js:\d+|\bat \w+ \(|prisma|postgres/i);
      }
    });

    it('accept a large body only where a file is expected', async () => {
      const owner = new Browser(t);
      await owner.register('Big Body Rentals');
      const padding = 'x'.repeat(150 * 1024);
      // An ordinary route refuses 150 kB.
      const ordinary = await owner.post('/customers', {
        firstName: 'Big',
        lastName: 'Body',
        phone: '09171234567',
        notes: padding,
      });
      expect(ordinary.status).toBe(413);
      // An import reads it, and answers about its content instead.
      const imported = await owner.post('/products/import', {
        csv: `name,category
${padding}`,
      });
      expect(imported.status).not.toBe(413);
      expect([200, 422]).toContain(imported.status);
    });

    it('do not say whether an email address has an account', async () => {
      const owner = new Browser(t);
      await owner.register('Enumeration Rentals');
      const known = owner.context!.user.email;
      const wrongPassword = await http
        .post('/api/v1/auth/login')
        .send({ email: known, password: 'Wrong-Password-000' });
      const noAccount = await http
        .post('/api/v1/auth/login')
        .send({ email: `nobody-${randomUUID()}@example.test`, password: 'Wrong-Password-000' });
      expect(wrongPassword.status).toBe(noAccount.status);
      expect(wrongPassword.body.error.code).toBe(noAccount.body.error.code);
      expect(wrongPassword.body.error.message).toBe(noAccount.body.error.message);

      const forgotKnown = await http.post('/api/v1/auth/forgot-password').send({ email: known });
      const forgotUnknown = await http
        .post('/api/v1/auth/forgot-password')
        .send({ email: `nobody-${randomUUID()}@example.test` });
      expect(forgotKnown.status).toBe(forgotUnknown.status);
      expect(forgotKnown.body).toEqual(forgotUnknown.body);
    });
  });

  // -------------------------------------------------------------------------
  describe('the database itself', () => {
    it('does not let the application rewrite or remove records of what happened', async () => {
      const owner = new Browser(t);
      await owner.register('Append Only Rentals');
      const tenantId = owner.context!.tenant!.id;
      // As the application connects: its own role, inside this business.
      const refused = async (sql: string) => {
        await expect(
          t.appDb.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
            return tx.$executeRawUnsafe(sql);
          }),
          sql,
        ).rejects.toThrow(/permission denied|append-only|may not be/i);
      };
      for (const table of [
        'audit_logs',
        'financial_ledger',
        'deposit_movements',
        'booking_status_history',
        'inventory_movements',
        'payment_allocations',
        'receipts',
        'document_downloads',
        'rental_extensions',
        'asset_conditions',
      ]) {
        await refused(`UPDATE "${table}" SET tenant_id = tenant_id`);
        await refused(`DELETE FROM "${table}"`);
      }
      for (const table of ['payments', 'refunds', 'rental_charges']) {
        await refused(`DELETE FROM "${table}"`);
      }
    });
  });

  // -------------------------------------------------------------------------
  describe('hostile input', () => {
    it('is stored and searched as plain text, never run as a query', async () => {
      const owner = new Browser(t);
      await owner.register('Injection Rentals');
      const tenantId = owner.context!.tenant!.id;
      const before = await t.platform.booking.count();

      for (const text of HOSTILE) {
        const created = await owner.post('/customers', {
          firstName: text,
          lastName: 'Tester',
          phone: '09171234567',
        });
        expect(created.status, text).toBe(201);
        const customer = created.body.data as CustomerInfo;
        // What comes back is exactly what was sent.
        expect(customer.firstName).toBe(text);

        const found = await owner.get(`/customers?q=${encodeURIComponent(text)}`);
        expect(found.status, text).toBe(200);
        const ids = (found.body.data as CustomerInfo[]).map((row) => row.id);
        expect(ids).toContain(customer.id);
        // A search never widens to rows that do not contain the text.
        expect(found.body.data.length).toBeLessThanOrEqual(HOSTILE.length);
      }
      // A quote that closes a string matches nothing instead of everything.
      const none = await owner.get(`/customers?q=${encodeURIComponent(`zzz' OR '1'='1`)}`);
      expect(none.body.data).toEqual([]);

      // The tables are still there and nothing leaked in from elsewhere.
      expect(await t.platform.booking.count()).toBe(before);
      expect(await t.platform.customer.count({ where: { tenantId } })).toBe(HOSTILE.length);
    });

    it('is refused where a value has a fixed shape', async () => {
      const owner = new Browser(t);
      await owner.register('Shape Rentals');
      const bad = encodeURIComponent(`' OR '1'='1`);
      const today = new Date().toISOString().slice(0, 10);
      for (const path of [
        `/bookings?status=${bad}`,
        `/bookings?branchId=${bad}`,
        `/bookings?sort=${bad}`,
        `/customers?page=${bad}`,
        `/customers?pageSize=100000`,
        `/reports/bookings?from=${today}&to=${today}&branchId=${bad}`,
        `/reports/bookings?from=${bad}&to=${today}`,
        `/reports/export?report=${bad}&from=${today}&to=${today}`,
        `/finance/summary?from=${bad}&to=${today}`,
        `/bookings/${bad}`,
        `/customers/${bad}`,
      ]) {
        const response = await owner.get(path);
        expect(response.status, path).toBe(422);
      }
    });

    it('cannot be used to set fields the caller does not own', async () => {
      const a = new Browser(t);
      await a.register('Assign A Rentals');
      const b = new Browser(t);
      await b.register('Assign B Rentals');
      const otherTenant = b.context!.tenant!.id;
      const otherBranch = ((await b.get('/branches').expect(200)).body.data as BranchInfo[])[0]!;

      // A tenant id, an id, a status and timestamps in the body are ignored.
      const created = await a.post('/customers', {
        id: randomUUID(),
        tenantId: otherTenant,
        tenant_id: otherTenant,
        status: 'BLOCKED',
        createdAt: '2000-01-01T00:00:00.000Z',
        firstName: 'Mallory',
        lastName: 'Tester',
        phone: '09171234567',
      });
      expect(created.status).toBe(201);
      const row = await t.platform.customer.findUniqueOrThrow({
        where: { id: created.body.data.id },
      });
      expect(row.tenantId).toBe(a.context!.tenant!.id);
      expect(row.createdAt.getFullYear()).toBeGreaterThan(2020);
      expect(await t.platform.customer.count({ where: { tenantId: otherTenant } })).toBe(0);

      // Another business's branch cannot be borrowed.
      const borrowed = await a.post('/bookings', {
        customerId: created.body.data.id,
        branchId: otherBranch.id,
        startsAt: '2027-05-01T09:00:00+08:00',
        endsAt: '2027-05-02T09:00:00+08:00',
        items: [{ productId: randomUUID() }],
      });
      expect([403, 404, 422]).toContain(borrowed.status);
      expect(await t.platform.booking.count({ where: { branchId: otherBranch.id } })).toBe(0);

      // Staff cannot raise their own role.
      const staff = await inviteAndAccept(t, a, 'STAFF');
      const roles = (await a.get('/roles').expect(200)).body.data as { id: string; key: string }[];
      const admin = roles.find((role) => role.key === 'TENANT_ADMIN')!;
      const raised = await staff.browser.put(`/members/${staff.membershipId}/roles`, {
        roleIds: [admin.id],
      });
      expect(raised.status).toBe(403);
    });
  });

  // -------------------------------------------------------------------------
  describe('a signed-in session', () => {
    it('needs its own anti-forgery token for every change', async () => {
      const owner = new Browser(t);
      await owner.register('Forgery Rentals');
      const login = await http
        .post('/api/v1/auth/login')
        .send({ email: owner.context!.user.email, password: 'Correct-Horse-42-Battery' });
      expect(login.status).toBe(200);
      const cookies = (login.headers['set-cookie'] as unknown as string[]).map(
        (cookie) => cookie.split(';')[0]!,
      );
      const body = { firstName: 'No', lastName: 'Token', phone: '09171234567' };

      const missing = await http.post('/api/v1/customers').set('Cookie', cookies).send(body);
      expect([missing.status, missing.body.error.code]).toEqual([403, 'CSRF_FAILED']);
      const wrong = await http
        .post('/api/v1/customers')
        .set('Cookie', cookies)
        .set('X-CSRF-Token', 'guess')
        .send(body);
      expect([wrong.status, wrong.body.error.code]).toEqual([403, 'CSRF_FAILED']);
      // Another session's token does not work either.
      const stolen = await http
        .post('/api/v1/customers')
        .set('Cookie', cookies)
        .set('X-CSRF-Token', owner.context!.csrfToken)
        .send(body);
      expect(stolen.status).toBe(403);
      // Reading needs no token.
      expect((await http.get('/api/v1/customers').set('Cookie', cookies)).status).toBe(200);
    });

    it('stops working the moment it is signed out', async () => {
      const owner = new Browser(t);
      await owner.register('Sign Out Rentals');
      const login = await http
        .post('/api/v1/auth/login')
        .send({ email: owner.context!.user.email, password: 'Correct-Horse-42-Battery' });
      const cookies = (login.headers['set-cookie'] as unknown as string[]).map(
        (cookie) => cookie.split(';')[0]!,
      );
      expect((await http.get('/api/v1/branches').set('Cookie', cookies)).status).toBe(200);
      await http.post('/api/v1/auth/logout').set('Cookie', cookies).send({});
      // The access token has not expired, but its session is gone.
      expect((await http.get('/api/v1/branches').set('Cookie', cookies)).status).toBe(401);
    });
  });
});
