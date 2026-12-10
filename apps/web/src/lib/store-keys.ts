import { SESSION_SCOPE } from '@/lib/query-keys';

/** What anyone may see of a business. Not tied to a session, so it survives signing in and out. */
const STORE = ['store'] as const;

export const storeKeys = {
  info: (slug: string) => [...STORE, slug, 'info'],
  products: (slug: string, query: unknown) => [...STORE, slug, 'products', query],
  product: (slug: string, productSlug: string) => [...STORE, slug, 'product', productSlug],
  /** Everything a new booking changes: free units, the month calendar, the day's slots. */
  availabilityAll: (slug: string) => [...STORE, slug, 'availability'],
  availability: (slug: string, request: unknown) => [
    ...STORE,
    slug,
    'availability',
    'check',
    request,
  ],
  calendar: (
    slug: string,
    query: { productId: string; variantId?: string; branchId: string; month: string },
  ) => [...STORE, slug, 'availability', 'calendar', query],
  slots: (slug: string, query: { productId: string; branchId: string; date: string }) => [
    ...STORE,
    slug,
    'availability',
    'slots',
    query,
  ],
  quote: (slug: string, request: unknown) => [...STORE, slug, 'quote', request],
};

/** The signed-in customer's own account with one business. Dropped when the session changes. */
export const portalKeys = {
  all: (slug: string) => [SESSION_SCOPE, 'portal', slug],
  session: (slug: string) => [SESSION_SCOPE, 'portal', slug, 'session'],
  dashboard: (slug: string) => [SESSION_SCOPE, 'portal', slug, 'dashboard'],
  bookings: (slug: string, query: { view: string; page: number }) => [
    SESSION_SCOPE,
    'portal',
    slug,
    'bookings',
    'list',
    query,
  ],
  booking: (slug: string, id: string) => [SESSION_SCOPE, 'portal', slug, 'bookings', 'detail', id],
  requests: (slug: string) => [SESSION_SCOPE, 'portal', slug, 'requests'],
  /** The customer's messages: the pages of the list and the unread count. */
  notificationsAll: (slug: string) => [SESSION_SCOPE, 'portal', slug, 'notifications'],
  /** Every page of the list, without the unread count. */
  notificationLists: (slug: string) => [SESSION_SCOPE, 'portal', slug, 'notifications', 'list'],
  notifications: (slug: string, query: { page: number }) => [
    SESSION_SCOPE,
    'portal',
    slug,
    'notifications',
    'list',
    query,
  ],
  notificationSummary: (slug: string) => [
    SESSION_SCOPE,
    'portal',
    slug,
    'notifications',
    'summary',
  ],
  quote: (slug: string, request: unknown) => [SESSION_SCOPE, 'portal', slug, 'quote', request],
};
