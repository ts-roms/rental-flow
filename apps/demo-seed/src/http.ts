import { createApiClient, type ApiClient } from '@rentflow/sdk';
import type { AuthContext, PermissionKey } from '@rentflow/types';

interface StoredCookie {
  value: string;
  path: string;
}

/**
 * The cookies of one signed-in person, kept the way a browser keeps them. The
 * API's session lives in HttpOnly cookies, so a Node client has to carry them
 * itself.
 */
class CookieJar {
  private readonly cookies = new Map<string, StoredCookie>();

  store(response: Response): void {
    for (const line of response.headers.getSetCookie()) {
      const [pair = '', ...attributes] = line.split(';').map((part) => part.trim());
      const separator = pair.indexOf('=');
      if (separator <= 0) continue;
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      let path = '/';
      let expired = value === '';
      for (const attribute of attributes) {
        const [key = '', setting = ''] = attribute.split('=');
        const lower = key.toLowerCase();
        if (lower === 'path' && setting) path = setting;
        if (lower === 'max-age' && Number(setting) <= 0) expired = true;
        if (lower === 'expires' && Date.parse(setting) <= Date.now()) expired = true;
      }
      if (expired) this.cookies.delete(name);
      else this.cookies.set(name, { value, path });
    }
  }

  header(url: URL): string | undefined {
    const pairs = [...this.cookies.entries()]
      .filter(([, cookie]) => url.pathname.startsWith(cookie.path))
      .map(([name, cookie]) => `${name}=${cookie.value}`);
    return pairs.length > 0 ? pairs.join('; ') : undefined;
  }
}

const MAX_RATE_LIMIT_RETRIES = 4;

/**
 * A `fetch` for one person: sends their cookies, remembers new ones, and when
 * the API says "too many requests" clears the counters and tries again. A
 * seed makes far more requests than a person does, so it must not stop there.
 */
function personalFetch(onRateLimited: () => Promise<void>): typeof globalThis.fetch {
  const jar = new CookieJar();
  return async (input, init) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    );
    for (let attempt = 0; ; attempt += 1) {
      const headers = new Headers(init?.headers);
      const cookie = jar.header(url);
      if (cookie) headers.set('Cookie', cookie);
      const response = await globalThis.fetch(url, { ...init, headers });
      jar.store(response);
      if (response.status !== 429 || attempt >= MAX_RATE_LIMIT_RETRIES) return response;
      await response.arrayBuffer().catch(() => undefined);
      await onRateLimited();
    }
  };
}

/** One person using the API: their own cookies and CSRF token, through the product's SDK. */
export interface Session {
  /** A short name for messages, such as "owner" or "cashier". */
  readonly label: string;
  readonly api: ApiClient;
  /** Who this is, once signed in. */
  context: AuthContext | undefined;
}

export function createSession(
  label: string,
  apiOrigin: string,
  onRateLimited: () => Promise<void>,
): Session {
  return {
    label,
    api: createApiClient({ baseUrl: apiOrigin, fetch: personalFetch(onRateLimited) }),
    context: undefined,
  };
}

export const userIdOf = (session: Session): string => {
  if (!session.context) throw new Error(`${session.label} is not signed in`);
  return session.context.user.id;
};

export const can = (session: Session, permission: PermissionKey): boolean =>
  session.context?.permissions.includes(permission) ?? false;
