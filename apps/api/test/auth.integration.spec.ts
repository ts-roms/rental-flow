import { PERMISSION_KEYS } from '@rentflow/types';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  Browser,
  PASSWORD,
  bootTestApp,
  cookieFrom,
  eventually,
  rawCookie,
  uniqueEmail,
  type TestApp,
} from './harness.js';

const NEW_PASSWORD = 'Another-Strong-77-Phrase';

describe('authentication', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootTestApp();
  });
  beforeEach(() => t.resetRateLimits());
  afterAll(() => t?.close());

  describe('registration', () => {
    it('creates a business, makes the registrant its owner, and signs them in', async () => {
      const browser = new Browser(t);
      const email = uniqueEmail('owner');
      const response = await browser.post('/auth/register', {
        businessName: 'Harbor Gowns & Suits',
        firstName: 'Olivia',
        lastName: 'Owner',
        email,
        password: PASSWORD,
      });

      expect(response.status).toBe(201);
      const context = response.body.data;
      expect(context.user).toMatchObject({ email, emailVerified: false, isPlatformAdmin: false });
      expect(context.tenant).toMatchObject({ currency: 'PHP', timezone: 'Asia/Manila' });
      expect(context.tenant.slug).toMatch(/^harbor-gowns-suits/);
      expect(context.roles.map((role: { key: string }) => role.key)).toEqual(['TENANT_OWNER']);
      expect(context.permissions).toEqual([...PERMISSION_KEYS].sort());
      expect(JSON.stringify(response.body)).not.toContain('passwordHash');

      const me = await browser.me();
      expect(me.status).toBe(200);
      expect(me.body.data.sessionId).toBe(context.sessionId);
    });

    it('offers the business types without a session: names and descriptions only', async () => {
      const response = await request(t.app.getHttpServer()).get('/api/v1/public/business-types');
      expect(response.status).toBe(200);
      const keys = response.body.data.map((type: { key: string }) => type.key);
      expect(keys).toEqual(expect.arrayContaining(['dress', 'car', 'sports-court']));
      expect(Object.keys(response.body.data[0]).sort()).toEqual(['description', 'key', 'name']);
    });

    it('sets up only the category for the business type chosen at sign-up', async () => {
      const browser = new Browser(t);
      const response = await browser.post('/auth/register', {
        businessName: 'Chosen Type Boutique',
        firstName: 'Bea',
        lastName: 'Boutique',
        email: uniqueEmail('boutique'),
        password: PASSWORD,
        businessTypes: ['dress'],
      });
      expect(response.status).toBe(201);

      const categories = await browser.get('/categories');
      expect(categories.status).toBe(200);
      expect(categories.body.data.map((row: { name: string }) => row.name)).toEqual([
        'Dress and fashion',
      ]);
      const detail = await browser.get(`/categories/${categories.body.data[0].id}`);
      expect(detail.body.data.attributes.length).toBeGreaterThan(0);

      // It counts as the business's one type so far.
      const allowance = await browser.get('/categories/business-type-allowance');
      expect(allowance.body.data.used).toBe(1);
    });

    it('takes one business type at sign-up, not several', async () => {
      const email = uniqueEmail('two-types');
      const response = await new Browser(t).post('/auth/register', {
        businessName: 'Two Types Co',
        firstName: 'A',
        lastName: 'B',
        email,
        password: PASSWORD,
        businessTypes: ['dress', 'car'],
      });
      expect(response.status).toBe(422);
      expect(response.body.error.details[0].path).toBe('businessTypes');
      const login = await new Browser(t).post('/auth/login', { email, password: PASSWORD });
      expect(login.status).toBe(401);
    });

    it('starts a business with no categories when none is chosen', async () => {
      const browser = new Browser(t);
      await browser.register();
      const categories = await browser.get('/categories');
      expect(categories.status).toBe(200);
      expect(categories.body.data).toEqual([]);
    });

    it('refuses a business type that is not offered, and creates nothing', async () => {
      const email = uniqueEmail('unknown-type');
      const response = await new Browser(t).post('/auth/register', {
        businessName: 'Unknown Type Co',
        firstName: 'A',
        lastName: 'B',
        email,
        password: PASSWORD,
        businessTypes: ['spaceships'],
      });
      expect(response.status).toBe(422);
      expect(response.body.error.details[0].path).toBe('businessTypes');

      const login = await new Browser(t).post('/auth/login', { email, password: PASSWORD });
      expect(login.status).toBe(401);
    });

    it('sets session cookies that scripts cannot read, with the refresh cookie scoped to auth', async () => {
      const browser = new Browser(t);
      const response = await browser.post('/auth/register', {
        businessName: 'Cookie Check',
        firstName: 'A',
        lastName: 'B',
        email: uniqueEmail(),
        password: PASSWORD,
      });
      const access = rawCookie(response, 'rf_access')!;
      const refresh = rawCookie(response, 'rf_refresh')!;
      expect(access).toMatch(/HttpOnly/i);
      expect(access).toMatch(/SameSite=Lax/i);
      expect(access).toMatch(/Path=\/(;|$)/);
      expect(refresh).toMatch(/HttpOnly/i);
      expect(refresh).toMatch(/Path=\/api\/v1\/auth/);
    });

    it('stores the password only as an Argon2id hash', async () => {
      const browser = new Browser(t);
      const { email } = await browser.register();
      const user = await t.platform.user.findUniqueOrThrow({ where: { email } });
      expect(user.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
      expect(user.passwordHash).not.toContain(PASSWORD);
    });

    it('gives two businesses with the same name different addresses', async () => {
      const first = await new Browser(t).register('Same Name Rentals');
      const second = await new Browser(t).register('Same Name Rentals');
      expect(first.context.tenant!.slug).not.toBe(second.context.tenant!.slug);
    });

    it('refuses an email that already has an account', async () => {
      const { email } = await new Browser(t).register();
      const response = await new Browser(t).post('/auth/register', {
        businessName: 'Second Business',
        firstName: 'A',
        lastName: 'B',
        email: email.toUpperCase(),
        password: PASSWORD,
      });
      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('EMAIL_TAKEN');
    });

    it.each([
      ['too short', 'Short1'],
      ['no number', 'OnlyLettersHere'],
      ['common', 'password123'],
    ])('rejects a password that is %s', async (_label, password) => {
      const response = await new Browser(t).post('/auth/register', {
        businessName: 'Weak Password Co',
        firstName: 'A',
        lastName: 'B',
        email: uniqueEmail(),
        password,
      });
      expect(response.status).toBe(422);
      expect(response.body.error.details[0].path).toBe('password');
    });
  });

  describe('sign-in', () => {
    it('signs in with the right password and records the attempt', async () => {
      const { email } = await new Browser(t).register();
      const browser = new Browser(t);
      const response = await browser.login(email);
      expect(response.status).toBe(200);
      expect(response.body.data.user.email).toBe(email);

      const history = await t.platform.loginHistory.findMany({ where: { email } });
      expect(history.some((entry) => entry.succeeded)).toBe(true);
    });

    it('answers a wrong password and an unknown email identically', async () => {
      const { email } = await new Browser(t).register();
      const wrong = await new Browser(t).login(email, 'Wrong-Password-99');
      const unknown = await new Browser(t).login(uniqueEmail('nobody'), 'Wrong-Password-99');
      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(401);
      expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
      expect(unknown.body.error.message).toBe(wrong.body.error.message);
      expect(rawCookie(wrong, 'rf_access')).toBeUndefined();
    });

    it('locks the account after five wrong passwords, even for the right one', async () => {
      const { email } = await new Browser(t).register();
      for (let attempt = 0; attempt < 5; attempt += 1) {
        expect((await new Browser(t).login(email, 'Wrong-Password-99')).status).toBe(401);
      }
      const locked = await new Browser(t).login(email);
      expect(locked.status).toBe(401);
      expect(locked.body.error.code).toBe('INVALID_CREDENTIALS');

      const user = await t.platform.user.findUniqueOrThrow({ where: { email } });
      expect(user.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
      const events = await t.platform.securityEvent.findMany({
        where: { userId: user.id, type: 'ACCOUNT_LOCKED' },
      });
      expect(events).toHaveLength(1);

      // Once the lock has passed, the right password works again.
      await t.platform.user.update({
        where: { id: user.id },
        data: { lockedUntil: new Date(Date.now() - 1000) },
      });
      expect((await new Browser(t).login(email)).status).toBe(200);
    });

    it('rate-limits repeated sign-in attempts for one email', async () => {
      const email = uniqueEmail('limited');
      let last: request.Response | undefined;
      for (let attempt = 0; attempt < 11; attempt += 1) {
        last = await new Browser(t).login(email, 'Wrong-Password-99');
      }
      expect(last!.status).toBe(429);
      expect(last!.body.error.code).toBe('RATE_LIMITED');
      expect(Number(last!.headers['retry-after'])).toBeGreaterThan(0);
    });
  });

  describe('protected routes', () => {
    it.each(['/auth/me', '/members', '/roles', '/audit-logs', '/auth/sessions'])(
      'GET %s requires a session',
      async (path) => {
        const response = await new Browser(t).get(path);
        expect(response.status).toBe(401);
        expect(response.body.error.code).toBe('UNAUTHENTICATED');
      },
    );

    it('rejects a forged access token', async () => {
      const response = await request(t.app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', 'rf_access=eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4Iiwic2lkIjoieSJ9.');
      expect(response.status).toBe(401);
    });

    it('rejects a state-changing request without the CSRF token', async () => {
      const browser = new Browser(t);
      await browser.register();
      browser.csrf = undefined;
      const response = await browser.post('/roles', { name: 'No CSRF', permissions: [] });
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('CSRF_FAILED');
    });

    it("rejects another session's CSRF token", async () => {
      const victim = new Browser(t);
      await victim.register();
      const other = new Browser(t);
      await other.register();
      victim.csrf = other.csrf;
      const response = await victim.post('/roles', { name: 'Wrong CSRF', permissions: [] });
      expect(response.body.error.code).toBe('CSRF_FAILED');
    });

    it('rejects a state-changing request from another origin', async () => {
      const response = await request(t.app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('Origin', 'https://evil.example')
        .send({ email: uniqueEmail(), password: PASSWORD });
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('ORIGIN_NOT_ALLOWED');
    });
  });

  describe('sessions and refresh tokens', () => {
    it('rotates the refresh token and keeps the session', async () => {
      const browser = new Browser(t);
      const registered = await browser.post('/auth/register', {
        businessName: 'Rotation Co',
        firstName: 'A',
        lastName: 'B',
        email: uniqueEmail(),
        password: PASSWORD,
      });
      const firstToken = cookieFrom(registered, 'rf_refresh')!;

      const refreshed = await browser.post('/auth/refresh');
      expect(refreshed.status).toBe(200);
      const secondToken = cookieFrom(refreshed, 'rf_refresh')!;
      expect(secondToken).not.toBe(firstToken);
      expect(refreshed.body.data.sessionId).toBe(registered.body.data.sessionId);
      expect((await browser.me()).status).toBe(200);
    });

    it('stores refresh tokens only as hashes', async () => {
      const browser = new Browser(t);
      const registered = await browser.post('/auth/register', {
        businessName: 'Hash Co',
        firstName: 'A',
        lastName: 'B',
        email: uniqueEmail(),
        password: PASSWORD,
      });
      const token = cookieFrom(registered, 'rf_refresh')!;
      const rows = await t.platform.refreshToken.findMany({
        where: { sessionId: registered.body.data.sessionId },
      });
      expect(rows).toHaveLength(1);
      expect(rows[0]!.tokenHash).not.toBe(token);
      expect(rows[0]!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    });

    it('treats an immediate repeat of a used refresh token as a duplicate, not theft', async () => {
      const browser = new Browser(t);
      const registered = await browser.post('/auth/register', {
        businessName: 'Grace Co',
        firstName: 'A',
        lastName: 'B',
        email: uniqueEmail(),
        password: PASSWORD,
      });
      const usedToken = cookieFrom(registered, 'rf_refresh')!;
      await browser.post('/auth/refresh');

      const repeat = await request(t.app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', `rf_refresh=${usedToken}`);
      expect(repeat.status).toBe(401);
      expect(repeat.body.error.code).toBe('REFRESH_IN_PROGRESS');
      expect((await browser.me()).status).toBe(200);
    });

    it('ends the whole session when a used refresh token comes back later', async () => {
      const browser = new Browser(t);
      const registered = await browser.post('/auth/register', {
        businessName: 'Reuse Co',
        firstName: 'A',
        lastName: 'B',
        email: uniqueEmail(),
        password: PASSWORD,
      });
      const sessionId = registered.body.data.sessionId as string;
      const stolen = cookieFrom(registered, 'rf_refresh')!;
      await browser.post('/auth/refresh');
      await t.platform.refreshToken.updateMany({
        where: { sessionId, usedAt: { not: null } },
        data: { usedAt: new Date(Date.now() - 60_000) },
      });

      const replay = await request(t.app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', `rf_refresh=${stolen}`);
      expect(replay.status).toBe(401);
      expect(replay.body.error.code).toBe('REFRESH_TOKEN_REUSED');

      // The legitimate browser is signed out too: the token may be in two hands.
      expect((await browser.me()).status).toBe(401);
      expect((await browser.post('/auth/refresh')).status).toBe(401);
      const session = await t.platform.session.findUniqueOrThrow({ where: { id: sessionId } });
      expect(session.revokedReason).toBe('refresh_token_reuse');
      const events = await t.platform.securityEvent.findMany({
        where: { type: 'REFRESH_TOKEN_REUSED', userId: session.userId },
      });
      expect(events).toHaveLength(1);
    });

    it('rejects refresh without a cookie or with an unknown token', async () => {
      const none = await new Browser(t).post('/auth/refresh');
      expect(none.status).toBe(401);
      const unknown = await request(t.app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', `rf_refresh=${'x'.repeat(43)}`);
      expect(unknown.status).toBe(401);
      expect(unknown.body.error.code).toBe('SESSION_EXPIRED');
    });

    it('signing out ends the session on the server, not just in the browser', async () => {
      const browser = new Browser(t);
      const registered = await browser.post('/auth/register', {
        businessName: 'Logout Co',
        firstName: 'A',
        lastName: 'B',
        email: uniqueEmail(),
        password: PASSWORD,
      });
      const access = cookieFrom(registered, 'rf_access')!;
      expect((await browser.post('/auth/logout')).status).toBe(204);

      // A copy of the old access token no longer works either.
      const replay = await request(t.app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', `rf_access=${access}`);
      expect(replay.status).toBe(401);
    });

    it('lists devices and signs out another device immediately', async () => {
      const first = new Browser(t);
      const { email } = await first.register();
      await first.allowSeveralSessions();
      const second = new Browser(t);
      await second.login(email);

      const list = await first.get('/auth/sessions').expect(200);
      expect(list.body.data).toHaveLength(2);
      const other = list.body.data.find((session: { current: boolean }) => !session.current);
      expect(other.id).toBe(second.context!.sessionId);

      expect((await first.delete(`/auth/sessions/${other.id}`)).status).toBe(204);
      expect((await second.me()).status).toBe(401);
      expect((await first.me()).status).toBe(200);
    });

    it("cannot sign out someone else's session", async () => {
      const mine = new Browser(t);
      await mine.register();
      const theirs = new Browser(t);
      await theirs.register();
      const response = await mine.delete(`/auth/sessions/${theirs.context!.sessionId}`);
      expect(response.status).toBe(404);
      expect((await theirs.me()).status).toBe(200);
    });

    it('signs out every other device at once', async () => {
      const first = new Browser(t);
      const { email } = await first.register();
      await first.allowSeveralSessions();
      const second = new Browser(t);
      await second.login(email);
      const third = new Browser(t);
      await third.login(email);

      const response = await first.delete('/auth/sessions');
      expect(response.status).toBe(200);
      expect(response.body.data).toEqual({ revoked: 2 });
      expect((await second.me()).status).toBe(401);
      expect((await third.me()).status).toBe(401);
      expect((await first.me()).status).toBe(200);
    });
  });

  describe('staff sign-in rules', () => {
    /** Moves a session's last use back, as if nobody had touched the app since. */
    const idleFor = (sessionId: string, seconds: number) =>
      t.platform.session.update({
        where: { id: sessionId },
        data: { lastActiveAt: new Date(Date.now() - seconds * 1000) },
      });

    it('starts a business with one session per person and a 15-minute idle time-out', async () => {
      const browser = new Browser(t);
      const { context } = await browser.register();
      expect(context.idleTimeoutSeconds).toBe(900);
      const rules = await browser.get('/business/sign-in-rules').expect(200);
      expect(rules.body.data).toEqual({ singleSession: true, idleTimeoutSeconds: 900 });
    });

    it('a new sign-in ends the other device, which is told why', async () => {
      const first = new Browser(t);
      const { email } = await first.register();
      const second = new Browser(t);
      expect((await second.login(email)).status).toBe(200);

      expect((await second.me()).status).toBe(200);
      expect((await first.me()).status).toBe(401);
      const refused = await first.post('/auth/refresh');
      expect(refused.status).toBe(401);
      expect(refused.body.error.code).toBe('SIGNED_IN_ELSEWHERE');

      const list = await second.get('/auth/sessions').expect(200);
      expect(list.body.data).toHaveLength(1);
      const event = await t.platform.securityEvent.findFirst({
        where: { type: 'SESSIONS_REPLACED', userId: second.context!.user.id },
      });
      expect(event?.metadata).toMatchObject({ ended: 1 });
    });

    it('leaves a session that acts in no business alone, such as on a public booking site', async () => {
      const first = new Browser(t);
      const { email, context } = await first.register();
      const elsewhere = await t.platform.session.create({
        data: {
          userId: context.user.id,
          tenantId: null,
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      });
      await new Browser(t).login(email);

      const row = await t.platform.session.findUniqueOrThrow({ where: { id: elsewhere.id } });
      expect(row.revokedAt).toBeNull();
    });

    it('keeps every session when the business allows several', async () => {
      const first = new Browser(t);
      const { email } = await first.register();
      await first.allowSeveralSessions();
      await new Browser(t).login(email);
      expect((await first.me()).status).toBe(200);
    });

    it('signs out a session left idle past the time-out, and says why', async () => {
      const browser = new Browser(t);
      const { context } = await browser.register();
      await browser.put('/business/sign-in-rules', {
        singleSession: true,
        idleTimeoutSeconds: 30,
      });
      // 30 seconds, plus the 10 the app may take to report use, plus 5 for the request.
      await idleFor(context.sessionId, 46);

      expect((await browser.me()).status).toBe(401);
      const row = await t.platform.session.findUniqueOrThrow({ where: { id: context.sessionId } });
      expect(row.revokedReason).toBe('idle');
      const refused = await browser.post('/auth/refresh');
      expect(refused.status).toBe(401);
      expect(refused.body.error.code).toBe('IDLE_TIMEOUT');
    });

    it('allows for use the app has not reported yet', async () => {
      const browser = new Browser(t);
      const { context } = await browser.register();
      await browser.put('/business/sign-in-rules', {
        singleSession: true,
        idleTimeoutSeconds: 30,
      });
      await idleFor(context.sessionId, 40);
      expect((await browser.me()).status).toBe(200);
    });

    it('reported use restarts the time-out; background requests do not', async () => {
      const browser = new Browser(t);
      const { context } = await browser.register();
      await browser.put('/business/sign-in-rules', {
        singleSession: true,
        idleTimeoutSeconds: 60,
      });
      await idleFor(context.sessionId, 50);

      // Reading data is not use.
      await browser.get('/auth/sessions').expect(200);
      let row = await t.platform.session.findUniqueOrThrow({ where: { id: context.sessionId } });
      expect(Date.now() - row.lastActiveAt.getTime()).toBeGreaterThan(45_000);

      expect((await browser.post('/auth/activity')).status).toBe(204);
      row = await t.platform.session.findUniqueOrThrow({ where: { id: context.sessionId } });
      expect(Date.now() - row.lastActiveAt.getTime()).toBeLessThan(5_000);
    });

    it('a reported use cannot bring back a session that has already timed out', async () => {
      const browser = new Browser(t);
      const { context } = await browser.register();
      await browser.put('/business/sign-in-rules', {
        singleSession: true,
        idleTimeoutSeconds: 30,
      });
      await idleFor(context.sessionId, 120);
      expect((await browser.post('/auth/activity')).status).toBe(401);
      expect((await browser.me()).status).toBe(401);
    });

    it('never signs out for inactivity when the business turns the time-out off', async () => {
      const browser = new Browser(t);
      const { context } = await browser.register();
      const saved = await browser.put('/business/sign-in-rules', {
        singleSession: true,
        idleTimeoutSeconds: null,
      });
      expect(saved.status).toBe(200);
      await idleFor(context.sessionId, 7 * 86_400);
      const me = await browser.me();
      expect(me.status).toBe(200);
      expect(me.body.data.idleTimeoutSeconds).toBeNull();
    });

    it('refuses a time-out under 30 seconds or over a day, and records a change once', async () => {
      const browser = new Browser(t);
      const { context } = await browser.register();
      expect(
        (
          await browser.put('/business/sign-in-rules', {
            singleSession: true,
            idleTimeoutSeconds: 10,
          })
        ).status,
      ).toBe(422);
      expect(
        (
          await browser.put('/business/sign-in-rules', {
            singleSession: true,
            idleTimeoutSeconds: 90_000,
          })
        ).status,
      ).toBe(422);
      await browser.put('/business/sign-in-rules', {
        singleSession: false,
        idleTimeoutSeconds: 300,
      });
      await browser.put('/business/sign-in-rules', {
        singleSession: false,
        idleTimeoutSeconds: 300,
      });
      const entries = await t.platform.auditLog.count({
        where: { tenantId: context.tenant!.id, action: 'business.sign_in_rules_changed' },
      });
      expect(entries).toBe(1);
    });
  });

  describe('email verification', () => {
    it('verifies the address with the emailed link, once', async () => {
      const browser = new Browser(t);
      const { email } = await browser.register();
      const token = t.mail.tokenFor(email, '/verify-email')!;
      expect(token).toBeDefined();

      expect((await new Browser(t).post('/auth/verify-email', { token })).status).toBe(204);
      expect((await browser.me()).body.data.user.emailVerified).toBe(true);

      const again = await new Browser(t).post('/auth/verify-email', { token });
      expect(again.status).toBe(400);
      expect(again.body.error.code).toBe('TOKEN_INVALID');
    });

    it('a resent link replaces the earlier one', async () => {
      const browser = new Browser(t);
      const { email } = await browser.register();
      const firstToken = t.mail.tokenFor(email, '/verify-email')!;
      expect((await browser.post('/auth/resend-verification')).status).toBe(204);
      const secondToken = t.mail.tokenFor(email, '/verify-email')!;
      expect(secondToken).not.toBe(firstToken);

      expect((await browser.post('/auth/verify-email', { token: firstToken })).status).toBe(400);
      expect((await browser.post('/auth/verify-email', { token: secondToken })).status).toBe(204);
    });

    it('rejects an expired link', async () => {
      const browser = new Browser(t);
      const { email, context } = await browser.register();
      const token = t.mail.tokenFor(email, '/verify-email')!;
      await t.platform.verificationToken.updateMany({
        where: { userId: context.user.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      expect((await browser.post('/auth/verify-email', { token })).status).toBe(400);
    });
  });

  describe('password reset', () => {
    it('resets the password, ends every session, and works only once', async () => {
      const browser = new Browser(t);
      const { email } = await browser.register();

      expect((await new Browser(t).post('/auth/forgot-password', { email })).status).toBe(204);
      const token = await eventually(() => t.mail.tokenFor(email, '/reset-password'));

      const reset = await new Browser(t).post('/auth/reset-password', {
        token,
        password: NEW_PASSWORD,
      });
      expect(reset.status).toBe(204);

      expect((await browser.me()).status).toBe(401);
      expect((await new Browser(t).login(email, PASSWORD)).status).toBe(401);
      expect((await new Browser(t).login(email, NEW_PASSWORD)).status).toBe(200);

      const again = await new Browser(t).post('/auth/reset-password', {
        token,
        password: 'Yet-Another-88-Phrase',
      });
      expect(again.status).toBe(400);
      expect(again.body.error.code).toBe('TOKEN_INVALID');
    });

    it('answers the same for an unknown email and sends nothing', async () => {
      const email = uniqueEmail('ghost');
      const response = await new Browser(t).post('/auth/forgot-password', { email });
      expect(response.status).toBe(204);
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(t.mail.sent.filter((job) => job.to === email)).toHaveLength(0);
    });

    it('rate-limits reset requests for one email', async () => {
      const email = uniqueEmail('flood');
      const statuses: number[] = [];
      for (let attempt = 0; attempt < 4; attempt += 1) {
        statuses.push((await new Browser(t).post('/auth/forgot-password', { email })).status);
      }
      expect(statuses).toEqual([204, 204, 204, 429]);
    });
  });

  describe('the profile', () => {
    it('changes the name on the account and returns the updated session', async () => {
      const browser = new Browser(t);
      await browser.register();
      const response = await browser.patch('/auth/me', { firstName: ' Rosa ', lastName: 'Reyes' });
      expect(response.status).toBe(200);
      expect(response.body.data.user).toMatchObject({ firstName: 'Rosa', lastName: 'Reyes' });

      const me = await browser.me();
      expect(me.body.data.user).toMatchObject({ firstName: 'Rosa', lastName: 'Reyes' });
    });

    it('refuses an empty name and ignores fields it does not change', async () => {
      const browser = new Browser(t);
      const { email } = await browser.register();
      const empty = await browser.patch('/auth/me', { firstName: '  ', lastName: 'Reyes' });
      expect(empty.status).toBe(422);

      const sneaky = await browser.patch('/auth/me', {
        firstName: 'Rosa',
        lastName: 'Reyes',
        email: uniqueEmail('other'),
        isPlatformAdmin: true,
      });
      expect(sneaky.status).toBe(200);
      expect(sneaky.body.data.user).toMatchObject({ email, isPlatformAdmin: false });
    });

    it('needs a signed-in session', async () => {
      const response = await new Browser(t).patch('/auth/me', {
        firstName: 'Rosa',
        lastName: 'Reyes',
      });
      expect(response.status).toBe(401);
    });
  });

  describe('changing the password', () => {
    it('requires the current password', async () => {
      const browser = new Browser(t);
      await browser.register();
      const response = await browser.post('/auth/change-password', {
        currentPassword: 'Not-The-Password-11',
        newPassword: NEW_PASSWORD,
      });
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
      expect(response.body.error.details[0].path).toBe('currentPassword');
    });

    it('changes the password, keeps this device, and signs out the others', async () => {
      const first = new Browser(t);
      const { email } = await first.register();
      await first.allowSeveralSessions();
      const second = new Browser(t);
      await second.login(email);

      const response = await first.post('/auth/change-password', {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      });
      expect(response.status).toBe(204);
      expect((await first.me()).status).toBe(200);
      expect((await second.me()).status).toBe(401);
      expect((await new Browser(t).login(email, NEW_PASSWORD)).status).toBe(200);
    });
  });
});
