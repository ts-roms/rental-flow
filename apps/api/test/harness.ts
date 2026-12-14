import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import type { AuthContext, SendMailJob } from '@rentflow/types';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PlatformPrismaService } from '../src/common/database/platform-prisma.service.js';
import { PrismaService } from '../src/common/database/prisma.service.js';
import { RedisService } from '../src/common/redis/redis.service.js';
import { RATE_LIMIT_KEY_PREFIX } from '../src/common/security/rate-limit.guard.js';
import { MailService } from '../src/modules/mail/mail.service.js';

export const PASSWORD = 'Correct-Horse-42-Battery';
const V1 = '/api/v1';

/**
 * Stands in for the mail queue so tests can read the links that would be
 * emailed. Everything else — database, Redis, guards, HTTP pipeline — is real.
 */
export class RecordingMail {
  readonly sent: SendMailJob[] = [];
  link(path: string, token: string): string {
    return `http://localhost:3000${path}?token=${encodeURIComponent(token)}`;
  }
  async send(job: SendMailJob): Promise<boolean> {
    this.sent.push(job);
    return true;
  }
  /** The token in the most recent message to `to` whose link goes to `path`. */
  tokenFor(to: string, path: string): string | undefined {
    for (const job of [...this.sent].reverse()) {
      if (job.to.toLowerCase() !== to.toLowerCase()) continue;
      const match = new RegExp(`${path}\\?token=([A-Za-z0-9_-]+)`).exec(job.text);
      if (match) return match[1];
    }
    return undefined;
  }
}

export interface TestApp {
  app: INestApplication;
  mail: RecordingMail;
  platform: PlatformPrismaService['client'];
  appDb: PrismaService['client'];
  resetRateLimits(): Promise<void>;
  close(): Promise<void>;
}

export async function bootTestApp(
  /** Lets a suite stand in for something outside the application, such as DNS. */
  customize: (builder: TestingModuleBuilder) => TestingModuleBuilder = (builder) => builder,
): Promise<TestApp> {
  const mail = new RecordingMail();
  const bootedAt = new Date();
  const moduleRef = await customize(
    Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue(mail),
  ).compile();
  const app = moduleRef.createNestApplication({ logger: false, rawBody: true });
  configureApp(app);
  await app.init();

  const redis = app.get(RedisService).client;
  const resetRateLimits = async (): Promise<void> => {
    const keys = await redis.keys(`${RATE_LIMIT_KEY_PREFIX}*`);
    if (keys.length > 0) await redis.del(...keys);
  };
  await resetRateLimits();

  return {
    app,
    mail,
    platform: app.get(PlatformPrismaService).client,
    appDb: app.get(PrismaService).client,
    resetRateLimits,
    close: async () => {
      // Tests share the development database. Messages they wrote must not be
      // picked up and sent by a worker that happens to be running.
      await app
        .get(PlatformPrismaService)
        .client.notification.updateMany({
          where: { status: 'PENDING', createdAt: { gte: bootedAt } },
          data: { status: 'SKIPPED', lastError: 'Written by an automated test run.' },
        })
        .catch(() => undefined);
      await app.close();
    },
  };
}

export const uniqueEmail = (label = 'user'): string =>
  `${label}-${randomBytes(6).toString('hex')}@example.test`;

/** One browser: keeps cookies between requests and sends the CSRF token like the SDK does. */
export class Browser {
  readonly agent: ReturnType<typeof request.agent>;
  csrf: string | undefined;
  context: AuthContext | undefined;

  constructor(private readonly testApp: TestApp) {
    this.agent = request.agent(testApp.app.getHttpServer());
  }

  private remember(response: request.Response): request.Response {
    const data = response.body?.data as Partial<AuthContext> | undefined;
    if (response.ok && data?.csrfToken && data.sessionId) {
      this.csrf = data.csrfToken;
      this.context = data as AuthContext;
    }
    return response;
  }

  get(path: string) {
    return this.agent.get(V1 + path);
  }

  private mutate(
    method: 'post' | 'put' | 'patch' | 'delete',
    path: string,
    body?: object,
    headers: Record<string, string> = {},
  ) {
    const call = this.agent[method](V1 + path);
    if (this.csrf) void call.set('X-CSRF-Token', this.csrf);
    void call.set(headers);
    return body === undefined ? call : call.send(body);
  }

  async post(path: string, body?: object, headers?: Record<string, string>) {
    return this.remember(await this.mutate('post', path, body, headers));
  }
  put(path: string, body?: object) {
    return this.mutate('put', path, body);
  }
  patch(path: string, body?: object) {
    return this.mutate('patch', path, body);
  }
  delete(path: string) {
    return this.mutate('delete', path);
  }

  async me(): Promise<request.Response> {
    return this.remember(await this.get('/auth/me'));
  }

  /** Registers a new business and leaves this browser signed in as its owner. */
  async register(businessName = 'Test Rentals', email = uniqueEmail('owner')) {
    const response = await this.post('/auth/register', {
      businessName,
      firstName: 'Olivia',
      lastName: 'Owner',
      email,
      password: PASSWORD,
    });
    if (response.status !== 201) {
      throw new Error(`register failed: ${response.status} ${JSON.stringify(response.body)}`);
    }
    return { email, context: this.context! };
  }

  login(email: string, password = PASSWORD) {
    return this.post('/auth/login', { email, password });
  }

  /**
   * Lets the business's staff be signed in on several devices at once, for
   * tests about having more than one session. A new business allows only one.
   */
  async allowSeveralSessions() {
    const response = await this.put('/business/sign-in-rules', {
      singleSession: false,
      idleTimeoutSeconds: 900,
    });
    if (response.status !== 200) {
      throw new Error(`sign-in rules failed: ${response.status} ${JSON.stringify(response.body)}`);
    }
  }
}

/** The raw value of a cookie set by a response. */
export function cookieFrom(response: request.Response, name: string): string | undefined {
  const header = response.headers['set-cookie'] as string[] | string | undefined;
  const cookies = Array.isArray(header) ? header : header ? [header] : [];
  for (const cookie of cookies) {
    if (cookie.startsWith(`${name}=`)) return cookie.slice(name.length + 1).split(';', 1)[0];
  }
  return undefined;
}

export function rawCookie(response: request.Response, name: string): string | undefined {
  const header = response.headers['set-cookie'] as string[] | string | undefined;
  const cookies = Array.isArray(header) ? header : header ? [header] : [];
  return cookies.find((cookie) => cookie.startsWith(`${name}=`));
}

/**
 * Owner invites `email` to `roleKey`; a new browser accepts it as a new person.
 * Returns that browser, signed in.
 */
export async function inviteAndAccept(
  testApp: TestApp,
  owner: Browser,
  roleKey: string,
  email = uniqueEmail(roleKey.toLowerCase()),
): Promise<{ browser: Browser; email: string; membershipId: string }> {
  const roles = (await owner.get('/roles').expect(200)).body.data as { id: string; key: string }[];
  const role = roles.find((candidate) => candidate.key === roleKey);
  if (!role) throw new Error(`role ${roleKey} not found`);
  const invited = await owner.post('/invitations', { email, roleId: role.id });
  if (invited.status !== 201) {
    throw new Error(`invite failed: ${invited.status} ${JSON.stringify(invited.body)}`);
  }
  const token = testApp.mail.tokenFor(email, '/accept-invite');
  if (!token) throw new Error('no invitation email recorded');

  const browser = new Browser(testApp);
  const accepted = await browser.post('/auth/invitations/accept', {
    token,
    firstName: 'Sam',
    lastName: 'Invited',
    password: PASSWORD,
  });
  if (accepted.status !== 200) {
    throw new Error(`accept failed: ${accepted.status} ${JSON.stringify(accepted.body)}`);
  }
  const members = (await owner.get('/members').expect(200)).body.data as {
    id: string;
    email: string;
  }[];
  const membershipId = members.find((member) => member.email === email)!.id;
  return { browser, email, membershipId };
}

/** Waits for work that the API deliberately does after responding. */
export async function eventually<T>(read: () => T | undefined, timeoutMs = 3_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error('timed out waiting for a value');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
