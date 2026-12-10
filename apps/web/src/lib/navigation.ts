import type { AuthContext } from '@rentflow/types';

export const APP_HOME = '/app';
export const ADMIN_HOME = '/admin';

const SIGNED_IN_AREAS = [APP_HOME, ADMIN_HOME];

/** Where a session starts: platform administrators without a business open the platform area. */
export function homePath(session: AuthContext | null): string {
  return session?.user.isPlatformAdmin && !session.tenant ? ADMIN_HOME : APP_HOME;
}

/**
 * The path to open after sign-in. Accepts only paths inside the signed-in areas,
 * so a crafted link cannot send someone to another site.
 */
export function safeNextPath(next: string | null | undefined, fallback: string = APP_HOME): string {
  if (!next) return fallback;
  const base = 'http://rentflow.invalid';
  let url: URL;
  try {
    // Parsing applies the browser's own normalisation (backslashes, "..", stray whitespace)
    // before the check, so what is tested is what would be navigated to.
    url = new URL(next, base);
  } catch {
    return fallback;
  }
  const inside = SIGNED_IN_AREAS.some(
    (area) => url.pathname === area || url.pathname.startsWith(`${area}/`),
  );
  if (url.origin !== base || !inside) return fallback;
  return url.pathname + url.search + url.hash;
}

export function loginPath(next: string): string {
  return `/login?next=${encodeURIComponent(next)}`;
}
