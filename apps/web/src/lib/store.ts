import { WEEKDAYS, type BusinessHours, type Weekday } from '@rentflow/types';
import { RESERVED_SLUGS, productSlugParamSchema, storeSlugParamSchema } from '@rentflow/validation';
import { API_URL } from '@/lib/api';
import { parseId } from '@/lib/url-state';

/**
 * A link inside a business's public site. Every store link is built here:
 * on the business's own domain the address has no "/<slug>" in front.
 * `path` starts with "/" and may carry a query string.
 */
export function storeHref(slug: string, path: string, customDomain: boolean): string {
  const inner = path === '/' ? '' : path;
  if (customDomain) return inner || '/';
  return `/${slug}${inner}`;
}

/** The full address of a picture. The API answers with a redirect to a short-lived link. */
export function storeImageUrl(path: string): string {
  return `${API_URL.replace(/\/+$/, '')}${path}`;
}

const PARSE_BASE = 'http://rentflow.invalid';

function parseLocalPath(next: string | null | undefined): URL | null {
  if (!next) return null;
  let url: URL;
  try {
    // Parsing applies the browser's own normalisation (backslashes, "..", stray whitespace)
    // before the checks, so what is tested is what would be navigated to.
    url = new URL(next, PARSE_BASE);
  } catch {
    return null;
  }
  // "//host" inside a path would become another site once the prefix is cut off.
  if (url.origin !== PARSE_BASE || url.pathname.includes('//')) return null;
  return url;
}

/** The `next` value for a store's sign-in page: always the full "/<slug>/…" form. */
export function storeNextParam(slug: string, path: string): string {
  return `/${slug}${path === '/' ? '' : path}`;
}

/**
 * Where to go after signing in on a store, as a path inside the store
 * ("/account", "/book?…"). Accepts only paths under "/<slug>/", so a crafted
 * link cannot send someone to another site or another business.
 */
export function safeStorePath(
  slug: string,
  next: string | null | undefined,
  fallback = '/account',
): string {
  const url = parseLocalPath(next);
  if (!url) return fallback;
  const prefix = `/${slug}`;
  if (!url.pathname.startsWith(`${prefix}/`)) return fallback;
  const inner = url.pathname.slice(prefix.length);
  // Never bounce between the sign-in pages.
  if (inner === '/login' || inner === '/register') return fallback;
  return inner + url.search + url.hash;
}

/** Top-level addresses of the application itself, which are never a business. */
const APP_ROUTES = new Set(['verify-email', 'forgot-password', 'reset-password', 'status']);

/**
 * The path an emailed link may continue to: a same-site path of the form
 * "/<slug>/…" on a business's public site. Null for anything else.
 */
export function safeStoreLandingPath(next: string | null | undefined): string | null {
  const url = parseLocalPath(next);
  if (!url) return null;
  const first = url.pathname.split('/')[1] ?? '';
  const slug = storeSlugParamSchema.safeParse(first);
  if (!slug.success || slug.data !== first) return null;
  if (RESERVED_SLUGS.has(first) || APP_ROUTES.has(first)) return null;
  if (!url.pathname.startsWith(`/${first}/`)) return null;
  return url.pathname + url.search + url.hash;
}

// --- What a customer has chosen, carried in the query string ---------------------------

export interface StoreSelection {
  productSlug: string;
  branchId: string;
  variantId: string | null;
  quantity: number;
  /** ISO instants. */
  startsAt: string;
  endsAt: string;
  addOns: { addOnId: string; quantity: number }[];
  discountCode: string | null;
}

function wholeNumber(value: string | null, min: number, max: number): number | null {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : null;
}

function instant(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** The selection as a query string, without the leading "?". */
export function selectionQuery(selection: StoreSelection): string {
  const params = new URLSearchParams({
    product: selection.productSlug,
    branch: selection.branchId,
    from: selection.startsAt,
    to: selection.endsAt,
  });
  if (selection.variantId) params.set('variant', selection.variantId);
  if (selection.quantity > 1) params.set('qty', String(selection.quantity));
  if (selection.addOns.length > 0) {
    params.set(
      'addons',
      selection.addOns.map((choice) => `${choice.addOnId}:${choice.quantity}`).join(','),
    );
  }
  if (selection.discountCode) params.set('code', selection.discountCode);
  return params.toString();
}

/** Reads a selection from the query string. Null when it is missing or cannot be used. */
export function parseSelection(params: {
  get(name: string): string | null;
}): StoreSelection | null {
  const product = productSlugParamSchema.safeParse(params.get('product') ?? '');
  const branchId = parseId(params.get('branch'));
  const startsAt = instant(params.get('from'));
  const endsAt = instant(params.get('to'));
  if (!product.success || !branchId || !startsAt || !endsAt) return null;
  if (Date.parse(endsAt) <= Date.parse(startsAt)) return null;

  const addOns: StoreSelection['addOns'] = [];
  for (const part of (params.get('addons') ?? '').split(',')) {
    if (!part) continue;
    const [id = '', count = '1'] = part.split(':');
    const addOnId = parseId(id);
    const quantity = wholeNumber(count, 1, 100);
    if (!addOnId || !quantity || addOns.some((choice) => choice.addOnId === addOnId)) return null;
    addOns.push({ addOnId, quantity });
  }
  const code = (params.get('code') ?? '').trim().toUpperCase().slice(0, 32);
  return {
    productSlug: product.data,
    branchId,
    variantId: parseId(params.get('variant')) ?? null,
    quantity: wholeNumber(params.get('qty') ?? '1', 1, 1000) ?? 1,
    startsAt,
    endsAt,
    addOns,
    discountCode: code || null,
  };
}

// --- Opening hours ---------------------------------------------------------------------

const WEEKDAY_NAMES: Record<Weekday, string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
};

/** "09:00" as "9:00 AM". An unreadable value is shown as it is. */
export function formatClock(time: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!match) return time;
  const hours = Number(match[1]);
  return `${hours % 12 === 0 ? 12 : hours % 12}:${match[2]} ${hours % 24 < 12 ? 'AM' : 'PM'}`;
}

/** The week's opening hours in order, Monday first. */
export function openingHours(hours: BusinessHours): { day: string; hours: string }[] {
  return WEEKDAYS.map((day) => {
    const open = hours[day];
    return {
      day: WEEKDAY_NAMES[day],
      hours: open ? `${formatClock(open.open)} – ${formatClock(open.close)}` : 'Closed',
    };
  });
}

/** Minutes after midnight the business opens on the weekday (0 = Monday), if it does. */
export function openingMinute(hours: BusinessHours, weekday: number): number | null {
  const day = WEEKDAYS[weekday];
  const open = day ? hours[day] : null;
  const match = open ? /^(\d{1,2}):(\d{2})$/.exec(open.open) : null;
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** An address on one line, leaving out the parts that are empty. */
export function addressLine(parts: readonly string[]): string {
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join(', ');
}
