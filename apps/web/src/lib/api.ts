import { createApiClient, type ApiClient } from '@rentflow/sdk';

/** Public origin of the RentFlow API. Inlined at build time. */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4100';

const SIGNED_IN_AREAS = ['/app', '/admin'];

/** Sends a signed-in area back to sign-in, remembering where the user was. */
function onSessionExpired(): void {
  if (typeof window === 'undefined') return;
  const { pathname, search } = window.location;
  const signedIn = SIGNED_IN_AREAS.some(
    (area) => pathname === area || pathname.startsWith(`${area}/`),
  );
  if (!signedIn) return;
  window.location.assign(`/login?next=${encodeURIComponent(pathname + search)}`);
}

export const api: ApiClient = createApiClient({ baseUrl: API_URL, onSessionExpired });
