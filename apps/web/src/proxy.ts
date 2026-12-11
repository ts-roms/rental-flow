import { ApiError } from '@rentflow/sdk';
import { NextResponse, type NextRequest } from 'next/server';
import { api } from '@/lib/api';
import { STORE_DOMAIN_HEADER } from '@/lib/store-domain';

/**
 * Custom domains.
 *
 * A business can point its own domain at RentFlow. A request whose Host is
 * not the application's own is looked up with the API; when the domain belongs
 * to a business, "/…" is served from "/<slug>/…" and a request header tells
 * the pages to build links without the "/<slug>" prefix.
 *
 * Requests for the application's own host pass through untouched, as do hosts
 * that cannot be a custom domain at all (localhost, IP addresses, single-label
 * names used inside a cluster). A domain nobody has verified gets a 404: it is
 * never served another business's site, and never the application itself.
 *
 * The web server must receive the visitor's Host header unchanged.
 */

const TTL_MS = 60_000;
const MAX_ENTRIES = 2000;
const LOOKUP_TIMEOUT_MS = 3000;

/** Answers kept for a minute, misses included. Per server process: good enough to spare the API. */
const answers = new Map<string, { slug: string | null; expires: number }>();

const DOMAIN = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

function ownHostname(): string | null {
  try {
    return new URL(process.env.APP_URL ?? '').hostname.toLowerCase();
  } catch {
    return null;
  }
}

function remember(host: string, slug: string | null): void {
  // Host headers are free to invent; do not let them grow the map without end.
  if (answers.size >= MAX_ENTRIES) answers.clear();
  answers.set(host, { slug, expires: Date.now() + TTL_MS });
}

/** The business a domain belongs to, null when it belongs to none, undefined when the API could not say. */
async function slugFor(host: string): Promise<string | null | undefined> {
  const known = answers.get(host);
  if (known && known.expires > Date.now()) return known.slug;
  try {
    const { slug } = await api.storeForHost(host, {
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });
    remember(host, slug);
    return slug;
  } catch (error) {
    // 404: not a verified domain. 400: not a domain name at all.
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) {
      remember(host, null);
      return null;
    }
    return undefined;
  }
}

function plain(status: number, message: string, headers: Record<string, string> = {}) {
  return new NextResponse(message, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex', ...headers },
  });
}

/**
 * Answered before any host is looked at: a platform's health check calls the
 * server under a host name of its own (Railway's is healthcheck.railway.app),
 * which would otherwise be taken for a custom domain nobody has verified.
 */
const HEALTH_PATH = '/healthz';

export async function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === HEALTH_PATH) return plain(200, 'ok');

  const own = ownHostname();
  const host = (request.headers.get('host') ?? '')
    .toLowerCase()
    .replace(/:\d+$/, '')
    .replace(/\.$/, '');

  // Without a configured application address there is nothing to compare against,
  // so custom domains stay off rather than risk hiding the application.
  const isApp =
    !own ||
    host === own ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    !DOMAIN.test(host);

  if (isApp) {
    // A self-hosted installation serves one business: the hosted service's
    // home page (pricing, sign-up) and its sign-up form do not apply. The API
    // refuses sign-up there in any case; this only spares people a dead end.
    if (process.env.DEPLOYMENT_MODE === 'onprem') {
      const { pathname } = request.nextUrl;
      if (pathname === '/' || pathname === '/register') {
        const url = request.nextUrl.clone();
        url.pathname = '/login';
        url.search = '';
        return NextResponse.redirect(url, 307);
      }
    }
    // Only this proxy may say that a request arrived on a custom domain.
    if (!request.headers.has(STORE_DOMAIN_HEADER)) return NextResponse.next();
    const headers = new Headers(request.headers);
    headers.delete(STORE_DOMAIN_HEADER);
    return NextResponse.next({ request: { headers } });
  }

  const slug = await slugFor(host);
  if (slug === undefined) {
    // Not cached, and not a 404: the site exists, it just cannot be shown right now.
    return plain(503, 'This site is temporarily unavailable. Please try again in a moment.', {
      'Retry-After': '30',
    });
  }
  if (slug === null) return plain(404, 'There is no site at this address.');

  const { pathname, search } = request.nextUrl;
  // RentFlow's own icons, for a business that has not uploaded a logo.
  if (pathname === '/favicon.ico' || pathname.startsWith('/icons/')) return NextResponse.next();
  // An address copied from the RentFlow site still carries the prefix: drop it.
  if (pathname === `/${slug}` || pathname.startsWith(`/${slug}/`)) {
    const inner = pathname.slice(slug.length + 1) || '/';
    return new NextResponse(null, { status: 307, headers: { Location: inner + search } });
  }

  const url = request.nextUrl.clone();
  url.pathname = `/${slug}${pathname === '/' ? '' : pathname}`;
  const headers = new Headers(request.headers);
  headers.set(STORE_DOMAIN_HEADER, '1');
  return NextResponse.rewrite(url, { request: { headers } });
}

export const config = {
  // Build output is the same on every host and needs no lookup.
  matcher: ['/((?!_next/).*)'],
};
