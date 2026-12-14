import type {
  AddOnQuery,
  AssetQuery,
  AuditQuery,
  BalanceQuery,
  BookingQueryInput,
  CustomerQueryInput,
  CustomerRequestQueryInput,
  DashboardStatsQueryInput,
  LedgerQuery,
  MovementQuery,
  OutstandingQuery,
  PaymentQuery,
  PlatformAuditQuery,
  PlatformInvoiceQuery,
  PlatformTenantQuery,
  PricingRuleQuery,
  ProductQuery,
  RefundQuery,
  RentalQuery,
  ResourceQuery,
} from '@rentflow/validation';

/** Prefix of everything that belongs to the current session and must be dropped when it changes. */
export const SESSION_SCOPE = 'session-data';

const BILLING = [SESSION_SCOPE, 'billing'] as const;
const PLATFORM = [SESSION_SCOPE, 'platform'] as const;
const CATALOG = [SESSION_SCOPE, 'catalog'] as const;
// Prices name categories, products, variants, and branches, so they refresh with the catalogue.
const PRICING = [...CATALOG, 'pricing'] as const;
const CUSTOMERS = [SESSION_SCOPE, 'customers'] as const;
const BOOKINGS = [SESSION_SCOPE, 'bookings'] as const;
const RENTALS = [SESSION_SCOPE, 'rentals'] as const;
const PAYMENTS = [SESSION_SCOPE, 'payments'] as const;
const FINANCE = [SESSION_SCOPE, 'finance'] as const;
const STOREFRONT = [SESSION_SCOPE, 'storefront'] as const;
const CUSTOMER_REQUESTS = [SESSION_SCOPE, 'customer-requests'] as const;
const NOTIFICATIONS = [SESSION_SCOPE, 'notifications'] as const;
const MAINTENANCE = [SESSION_SCOPE, 'maintenance'] as const;
const DASHBOARD = [SESSION_SCOPE, 'dashboard'] as const;

/**
 * What the dashboard's figures are counted from. Invalidating any of these
 * also refreshes the dashboard (see `lib/query-client.ts`), so a change names
 * only the data it changed.
 */
export const DASHBOARD_SOURCES: readonly (readonly string[])[] = [
  BOOKINGS,
  RENTALS,
  CATALOG,
  PAYMENTS,
  FINANCE,
  CUSTOMER_REQUESTS,
  MAINTENANCE,
];
const REPORTS = [SESSION_SCOPE, 'reports'] as const;
const AI = [SESSION_SCOPE, 'ai'] as const;

export const queryKeys = {
  me: ['auth', 'me'],
  sessions: [SESSION_SCOPE, 'sessions'],
  members: [SESSION_SCOPE, 'members'],
  invitations: [SESSION_SCOPE, 'invitations'],
  roles: [SESSION_SCOPE, 'roles'],
  permissions: [SESSION_SCOPE, 'permissions'],
  audit: (query: Partial<AuditQuery>) => [SESSION_SCOPE, 'audit', query],
  business: [SESSION_SCOPE, 'business'],
  signInRules: [SESSION_SCOPE, 'business', 'sign-in-rules'],
  holidays: [SESSION_SCOPE, 'holidays'],
  branches: [SESSION_SCOPE, 'branches'],
  /** The plans on the public pricing page; the same for everyone, signed in or not. */
  publicPlans: ['public-plans'],
  pricingNotice: ['pricing-notice'],
  businessTypes: ['business-types'],
  billing: {
    /** Every billing query of the current business. */
    all: BILLING,
    overview: [...BILLING, 'overview'],
    plans: [...BILLING, 'plans'],
    invoices: [...BILLING, 'invoices'],
  },
  catalog: {
    /** Categories, products, and everything held in stock. They change together, so they refresh together. */
    all: CATALOG,
    categories: [...CATALOG, 'categories'],
    category: (id: string) => [...CATALOG, 'categories', id],
    templates: [...CATALOG, 'category-templates'],
    businessTypeAllowance: [...CATALOG, 'business-type-allowance'],
    products: (query: Partial<ProductQuery>) => [...CATALOG, 'products', 'list', query],
    product: (id: string) => [...CATALOG, 'products', 'detail', id],
    assets: (query: Partial<AssetQuery>) => [...CATALOG, 'assets', 'list', query],
    asset: (id: string) => [...CATALOG, 'assets', 'detail', id],
    balances: (query: Partial<BalanceQuery>) => [...CATALOG, 'balances', query],
    movements: (query: Partial<MovementQuery>) => [...CATALOG, 'movements', query],
    /** The inventory dashboard. Under the catalogue, so every stock change refreshes it. */
    inventoryDashboard: (months: number) => [...CATALOG, 'inventory-dashboard', months],
    resources: (query: Partial<ResourceQuery>) => [...CATALOG, 'resources', 'list', query],
    resource: (id: string) => [...CATALOG, 'resources', 'detail', id],
  },
  pricing: {
    /** Rates, pricing rules, add-ons, discount codes, rental rules, and blackout dates. */
    all: PRICING,
    rates: (productId: string) => [...PRICING, 'rates', productId],
    rules: (query: PricingRuleQuery) => [...PRICING, 'rules', query],
    addOns: (query: AddOnQuery) => [...PRICING, 'add-ons', query],
    discountCodes: [...PRICING, 'discount-codes'],
    /** Every rental rule query, including the rules in effect for one product. */
    rentalRules: [...PRICING, 'rental-rules'],
    rentalRuleSets: [...PRICING, 'rental-rules', 'sets'],
    effectiveRules: (productId: string) => [...PRICING, 'rental-rules', 'effective', productId],
    blackouts: [...PRICING, 'blackouts'],
    /** A price preview. `request` is the quote body, or its serialised form. */
    quote: (request: unknown) => [...PRICING, 'quote', request],
  },
  customers: {
    all: CUSTOMERS,
    list: (query: Partial<CustomerQueryInput>) => [...CUSTOMERS, 'list', query],
    detail: (id: string) => [...CUSTOMERS, 'detail', id],
    documents: (id: string) => [...CUSTOMERS, 'documents', id],
  },
  bookings: {
    /** Bookings and everything that follows from them: availability, slots, the timeline, blocks. */
    all: BOOKINGS,
    list: (query: Partial<BookingQueryInput>) => [...BOOKINGS, 'list', query],
    detail: (id: string) => [...BOOKINGS, 'detail', id],
    /** Every booking that overlaps a window, all pages together. */
    window: (query: { branchId: string; from: string; to: string }) => [
      ...BOOKINGS,
      'window',
      query,
    ],
    availability: (query: unknown) => [...BOOKINGS, 'availability', query],
    slots: (query: { productId: string; branchId: string; date: string }) => [
      ...BOOKINGS,
      'slots',
      query,
    ],
    timeline: (query: { branchId: string; from: string; to: string; productId?: string }) => [
      ...BOOKINGS,
      'timeline',
      query,
    ],
    blocks: (branchId: string) => [...BOOKINGS, 'blocks', branchId],
    /** What a booking owes and has paid. It changes with the booking, so it refreshes with it. */
    finance: (id: string) => [...BOOKINGS, 'finance', id],
  },
  rentals: {
    /** Rentals, hand-over readiness, agreements, and the agreement wording. */
    all: RENTALS,
    list: (query: Partial<Omit<RentalQuery, 'overdue'>> & { overdue?: boolean }) => [
      ...RENTALS,
      'list',
      query,
    ],
    detail: (id: string) => [...RENTALS, 'detail', id],
    /** The rental a booking became, looked up by the booking. */
    ofBooking: (bookingId: string) => [...RENTALS, 'of-booking', bookingId],
    readiness: (bookingId: string) => [...RENTALS, 'readiness', bookingId],
    contracts: (bookingId: string) => [...RENTALS, 'contracts', bookingId],
    returnPreview: (id: string, returnedAt: string | undefined) => [
      ...RENTALS,
      'return-preview',
      id,
      returnedAt ?? 'now',
    ],
    templates: [...RENTALS, 'templates'],
    templateFields: [...RENTALS, 'template-fields'],
  },
  payments: {
    /** The payment and refund lists. */
    all: PAYMENTS,
    list: (query: Partial<PaymentQuery>) => [...PAYMENTS, 'list', query],
    refunds: (query: Partial<RefundQuery>) => [...PAYMENTS, 'refunds', query],
  },
  finance: {
    /** The money reports: the period summary, what is owed, the ledger, and the trial balance. */
    all: FINANCE,
    summary: (query: { from: string; to: string; branchId?: string }) => [
      ...FINANCE,
      'summary',
      query,
    ],
    outstanding: (query: Partial<OutstandingQuery>) => [...FINANCE, 'outstanding', query],
    ledger: (query: Partial<LedgerQuery>) => [...FINANCE, 'ledger', query],
    trialBalance: (query: { from?: string; to?: string }) => [...FINANCE, 'trial-balance', query],
  },
  storefront: {
    /** The public site's settings, pictures, and domains. */
    all: STOREFRONT,
    settings: [...STOREFRONT, 'settings'],
    domains: [...STOREFRONT, 'domains'],
    productImages: (productId: string) => [...STOREFRONT, 'product-images', productId],
  },
  customerRequests: {
    /** What customers asked for through the portal, and how many still wait. */
    all: CUSTOMER_REQUESTS,
    list: (query: Partial<CustomerRequestQueryInput>) => [...CUSTOMER_REQUESTS, 'list', query],
    openCount: [...CUSTOMER_REQUESTS, 'open-count'],
  },
  maintenance: {
    /** Requests, work orders, schedules, the overview figures, and each unit's history. */
    all: MAINTENANCE,
    overview: [...MAINTENANCE, 'overview'],
    history: (unit: { assetId: string } | { resourceId: string }) => [
      ...MAINTENANCE,
      'history',
      unit,
    ],
    requests: (query: object) => [...MAINTENANCE, 'requests', query],
    workOrders: (query: object) => [...MAINTENANCE, 'work-orders', 'list', query],
    workOrder: (id: string) => [...MAINTENANCE, 'work-orders', 'detail', id],
    schedules: (query: object) => [...MAINTENANCE, 'schedules', query],
    /** Units offered in the maintenance unit picker. */
    units: (query: object) => [...MAINTENANCE, 'units', query],
    /**
     * A short-lived link to one photograph. Kept apart from `all` on purpose: every link asked
     * for is recorded, so links are not fetched again each time maintenance data refreshes.
     */
    photoLink: (workOrderId: string, photoId: string) => [
      SESSION_SCOPE,
      'maintenance-photo-link',
      workOrderId,
      photoId,
    ],
  },
  dashboard: {
    /** Every dashboard figure. Refreshed with any of `DASHBOARD_SOURCES`. */
    all: DASHBOARD,
    stats: (query: DashboardStatsQueryInput) => [...DASHBOARD, 'stats', query],
    /** The bookings report for the dashboard's period: bookings made per day and by category. */
    bookingsReport: (query: { from: string; to: string }) => [
      ...DASHBOARD,
      'bookings-report',
      query,
    ],
  },
  reports: {
    all: REPORTS,
    dashboard: [...REPORTS, 'dashboard'],
    /** One report (bookings, rentals, inventory…) for one set of filters. */
    of: (report: string, query: object) => [...REPORTS, report, query],
  },
  ai: {
    all: AI,
    status: [...AI, 'status'],
    conversations: [...AI, 'conversations'],
    conversation: (id: string) => [...AI, 'conversations', id],
    recommendations: (status: string) => [...AI, 'recommendations', status],
  },
  notifications: {
    /** A person's own messages and switches, and the business's notification settings and log. */
    all: NOTIFICATIONS,
    /** Every query about the signed-in person's own messages: the lists and the unread count. */
    inbox: [...NOTIFICATIONS, 'inbox'],
    /** Every page of the lists, without the unread count. */
    inboxLists: [...NOTIFICATIONS, 'inbox', 'list'],
    inboxList: (query: object) => [...NOTIFICATIONS, 'inbox', 'list', query],
    inboxSummary: [...NOTIFICATIONS, 'inbox', 'summary'],
    myPreferences: [...NOTIFICATIONS, 'my-preferences'],
    settings: [...NOTIFICATIONS, 'settings'],
    /** The log of sent messages: its pages and each opened message. */
    deliveriesAll: [...NOTIFICATIONS, 'deliveries'],
    deliveries: (query: object) => [...NOTIFICATIONS, 'deliveries', 'list', query],
    delivery: (id: string) => [...NOTIFICATIONS, 'deliveries', 'detail', id],
  },
  platform: {
    /** Every platform administration query. */
    all: PLATFORM,
    dashboard: [...PLATFORM, 'dashboard'],
    tenants: (query: Partial<PlatformTenantQuery>) => [...PLATFORM, 'tenants', 'list', query],
    tenant: (id: string) => [...PLATFORM, 'tenants', 'detail', id],
    plans: [...PLATFORM, 'plans'],
    invoices: (query: Partial<PlatformInvoiceQuery>) => [...PLATFORM, 'invoices', query],
    settings: [...PLATFORM, 'settings'],
    licence: [...PLATFORM, 'licence'],
    audit: (query: Partial<PlatformAuditQuery>) => [...PLATFORM, 'audit', query],
  },
  /** Hosted service or self-hosted: the same for everyone, signed in or not. */
  deployment: ['deployment'],
  invitationPreview: (token: string) => ['invitation-preview', token],
  emailVerification: (token: string) => ['email-verification', token],
} as const;
