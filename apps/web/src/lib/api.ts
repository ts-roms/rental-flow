import { createApiClient, type ApiClient } from '@rentflow/sdk';
import { loginPath, signOutReasonFor } from './navigation';

/** Inlined at build time. */
const BUILT_API_URL = process.env.NEXT_PUBLIC_API_URL;

/**
 * An image built with NEXT_PUBLIC_API_URL=same-origin serves any address: a
 * reverse proxy puts the API under the same host as the pages (/api/...), so
 * the browser needs no address compiled in. The self-hosted package is built
 * this way, one image for every customer.
 */
const SAME_ORIGIN = BUILT_API_URL === 'same-origin';

/**
 * Public origin of the RentFlow API, for links placed in pages. Empty when the
 * API shares the pages' origin, which makes those links relative.
 */
export const API_URL = SAME_ORIGIN ? '' : (BUILT_API_URL ?? 'http://localhost:4100');

/**
 * Where requests go. In the browser: the public origin. On the web server:
 * API_INTERNAL_URL when set (the API's address inside the deployment, read at
 * run time), so that rendering a page does not go out through the proxy and
 * back in.
 */
export function apiRequestUrl(): string {
  if (typeof window !== 'undefined') return API_URL || window.location.origin;
  return process.env.API_INTERNAL_URL || API_URL || process.env.APP_URL || 'http://localhost:4100';
}

const SIGNED_IN_AREAS = ['/app', '/admin'];

/** Sends a signed-in area back to sign-in, remembering where the user was and why. */
function onSessionExpired(code?: string): void {
  if (typeof window === 'undefined') return;
  const { pathname, search } = window.location;
  const signedIn = SIGNED_IN_AREAS.some(
    (area) => pathname === area || pathname.startsWith(`${area}/`),
  );
  if (!signedIn) return;
  window.location.assign(loginPath(pathname + search, signOutReasonFor(code)));
}

export const api: ApiClient = createApiClient({
  baseUrl: apiRequestUrl(),
  onSessionExpired,
});
