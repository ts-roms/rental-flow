import type { AuthContext } from '@rentflow/types';
import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from './client.js';
import { ApiError } from './errors.js';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const context = (csrfToken: string): AuthContext => ({
  sessionId: 's1',
  user: {
    id: 'u1',
    email: 'maria@example.com',
    firstName: 'Maria',
    lastName: 'Santos',
    emailVerified: true,
    isPlatformAdmin: false,
  },
  tenant: null,
  roles: [],
  permissions: [],
  memberships: [],
  subscriptionStatus: null,
  features: [],
  branchIds: null,
  idleTimeoutSeconds: null,
  deployment: { mode: 'cloud', licence: null },
  csrfToken,
});

const unauthenticated = () =>
  jsonResponse(401, { error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } });

/** Routes fake responses by "METHOD path"; each entry is consumed in order. */
function router(routes: Record<string, (() => Response)[]>) {
  const calls: { key: string; headers: Record<string, string> }[] = [];
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const key = `${init?.method} ${new URL(String(input)).pathname}`;
    calls.push({ key, headers: (init?.headers ?? {}) as Record<string, string> });
    const next = routes[key]?.shift();
    if (!next) throw new Error(`Unexpected request: ${key}`);
    return next();
  });
  return { fetchMock, calls };
}

describe('transport', () => {
  it('unwraps the data envelope and sends credentials', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse(200, { data: { status: 'ok', checks: { database: { status: 'up' } } } }),
    );
    const client = createApiClient({ baseUrl: 'http://api.test/', fetch: fetchMock });

    const report = await client.health.ready();

    expect(report.checks.database?.status).toBe('up');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe('http://api.test/health/ready');
    expect(init?.credentials).toBe('include');
  });

  it('serialises query parameters and JSON bodies', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(200, { data: [] }));
    const client = createApiClient({ baseUrl: 'http://api.test', fetch: fetchMock });

    await client.request('POST', '/api/v1/things', {
      query: { page: 2, q: 'a b', skip: undefined, empty: '' },
      body: { name: 'x' },
    });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe('http://api.test/api/v1/things?page=2&q=a+b');
    expect(init?.body).toBe('{"name":"x"}');
    expect((init?.headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });

  it('asks for the dashboard figures with the period as dates', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse(200, {
        data: {
          period: { from: '2026-12-01', to: '2026-12-10' },
          previousPeriod: { from: '2026-11-01', to: '2026-11-10' },
          timezone: 'Asia/Manila',
          rentals: { active: 3, overdue: 1 },
        },
      }),
    );
    const client = createApiClient({ baseUrl: 'http://api.test', fetch: fetchMock });

    const stats = await client.reports.dashboard({
      from: '2026-12-01',
      to: '2026-12-10',
      prevFrom: '2026-11-01',
      prevTo: '2026-11-10',
    });

    expect(stats.rentals).toEqual({ active: 3, overdue: 1 });
    expect(stats.bookings).toBeUndefined();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(
      'http://api.test/api/v1/reports/dashboard?from=2026-12-01&to=2026-12-10&prevFrom=2026-11-01&prevTo=2026-11-10',
    );
    expect(init?.method).toBe('GET');
  });

  it('maps an error envelope to ApiError', async () => {
    const client = createApiClient({
      baseUrl: 'http://api.test',
      fetch: async () =>
        jsonResponse(503, {
          error: {
            code: 'SERVICE_UNAVAILABLE',
            message: 'Not ready',
            details: [{ path: 'redis', message: 'down' }],
            requestId: 'req-1',
          },
        }),
    });

    const error = await client.health.ready().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      requestId: 'req-1',
      details: [{ path: 'redis', message: 'down' }],
    });
  });

  it('reports non-envelope failures as UNEXPECTED_RESPONSE', async () => {
    const client = createApiClient({
      baseUrl: 'http://api.test',
      fetch: async () => new Response('<html>Bad gateway</html>', { status: 502 }),
    });
    await expect(client.health.live()).rejects.toMatchObject({
      status: 502,
      code: 'UNEXPECTED_RESPONSE',
    });
  });

  it('reports transport failures as NETWORK_ERROR', async () => {
    const client = createApiClient({
      baseUrl: 'http://api.test',
      fetch: async () => {
        throw new TypeError('fetch failed');
      },
    });
    await expect(client.health.live()).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('accepts 204 responses with no body', async () => {
    const client = createApiClient({
      baseUrl: 'http://api.test',
      fetch: async () => new Response(null, { status: 204 }),
    });
    await expect(client.auth.resendVerification()).resolves.toBeUndefined();
  });

  it('returns items with pagination for list endpoints', async () => {
    const pagination = { page: 2, pageSize: 10, total: 11, totalPages: 2 };
    const client = createApiClient({
      baseUrl: 'http://api.test',
      fetch: async () => jsonResponse(200, { data: [{ id: 'a1' }], meta: { pagination } }),
    });
    await expect(client.audit.list({ page: 2 })).resolves.toEqual({
      items: [{ id: 'a1' }],
      pagination,
    });
  });
});

describe('CSRF token', () => {
  it('is remembered from login and sent on state-changing requests only', async () => {
    const { fetchMock, calls } = router({
      'POST /api/v1/auth/login': [() => jsonResponse(200, { data: context('csrf-1') })],
      'GET /api/v1/members': [() => jsonResponse(200, { data: [] })],
      'DELETE /api/v1/members/m1': [() => new Response(null, { status: 204 })],
    });
    const client = createApiClient({ baseUrl: 'http://api.test', fetch: fetchMock });

    await client.auth.login({ email: 'maria@example.com', password: 'x' });
    await client.members.list();
    await client.members.remove('m1');

    expect(calls[0]!.headers['X-CSRF-Token']).toBeUndefined();
    expect(calls[1]!.headers['X-CSRF-Token']).toBeUndefined();
    expect(calls[2]!.headers['X-CSRF-Token']).toBe('csrf-1');
  });
});

describe('session refresh', () => {
  it('refreshes once after a 401 and retries the request with the new CSRF token', async () => {
    const { fetchMock, calls } = router({
      'DELETE /api/v1/members/m1': [unauthenticated, () => new Response(null, { status: 204 })],
      'POST /api/v1/auth/refresh': [() => jsonResponse(200, { data: context('csrf-2') })],
    });
    const client = createApiClient({ baseUrl: 'http://api.test', fetch: fetchMock });

    await client.members.remove('m1');

    expect(calls.map((call) => call.key)).toEqual([
      'DELETE /api/v1/members/m1',
      'POST /api/v1/auth/refresh',
      'DELETE /api/v1/members/m1',
    ]);
    expect(calls[2]!.headers['X-CSRF-Token']).toBe('csrf-2');
  });

  it('shares one refresh between concurrent requests', async () => {
    const { fetchMock, calls } = router({
      'GET /api/v1/members': [unauthenticated, () => jsonResponse(200, { data: [] })],
      'GET /api/v1/roles': [unauthenticated, () => jsonResponse(200, { data: [] })],
      'POST /api/v1/auth/refresh': [() => jsonResponse(200, { data: context('csrf-2') })],
    });
    const client = createApiClient({ baseUrl: 'http://api.test', fetch: fetchMock });

    await Promise.all([client.members.list(), client.roles.list()]);

    expect(calls.filter((call) => call.key === 'POST /api/v1/auth/refresh')).toHaveLength(1);
  });

  it('reports session expiry when the refresh fails, without looping', async () => {
    const onSessionExpired = vi.fn();
    const { fetchMock, calls } = router({
      'GET /api/v1/members': [unauthenticated],
      'POST /api/v1/auth/refresh': [unauthenticated],
    });
    const client = createApiClient({
      baseUrl: 'http://api.test',
      fetch: fetchMock,
      onSessionExpired,
    });

    await expect(client.members.list()).rejects.toMatchObject({ status: 401 });
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(2);
  });

  it('passes on why the session ended, so the app can tell the person', async () => {
    const onSessionExpired = vi.fn();
    const { fetchMock } = router({
      'GET /api/v1/members': [unauthenticated],
      'POST /api/v1/auth/refresh': [
        () =>
          jsonResponse(401, {
            error: { code: 'SIGNED_IN_ELSEWHERE', message: 'You signed in on another device.' },
          }),
      ],
    });
    const client = createApiClient({
      baseUrl: 'http://api.test',
      fetch: fetchMock,
      onSessionExpired,
    });

    await expect(client.members.list()).rejects.toMatchObject({ status: 401 });
    expect(onSessionExpired).toHaveBeenCalledWith('SIGNED_IN_ELSEWHERE');
  });

  it('does not try to refresh when signing in fails', async () => {
    const { fetchMock, calls } = router({
      'POST /api/v1/auth/login': [
        () =>
          jsonResponse(401, { error: { code: 'INVALID_CREDENTIALS', message: 'Invalid login.' } }),
      ],
    });
    const client = createApiClient({ baseUrl: 'http://api.test', fetch: fetchMock });

    await expect(
      client.auth.login({ email: 'maria@example.com', password: 'wrong' }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(calls).toHaveLength(1);
  });
});
