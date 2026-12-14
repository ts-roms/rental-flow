export type TenantStatus = 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
export type SubscriptionStatus = 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELLED' | 'EXPIRED';
export type BillingInterval = 'MONTHLY' | 'ANNUAL';
export type InvoiceStatus = 'OPEN' | 'PAID' | 'VOID';
export type SubscriptionPaymentMethod = 'CASH' | 'BANK_TRANSFER' | 'GATEWAY' | 'OTHER';

/** Subscription states in which the business may keep working. */
export const USABLE_SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = [
  'TRIALING',
  'ACTIVE',
  'PAST_DUE',
];

/**
 * Features a plan can unlock. Plans list these keys as data; the API checks
 * them. Later phases add keys as they build the features.
 */
export const FEATURES = {
  custom_roles: 'Custom roles',
  audit_log: 'Audit log',
  ai_assistant: 'AI assistant',
  voice_transcription: 'Recorded voice questions',
  advanced_reports: 'Advanced reports',
  api_access: 'API access',
  custom_domain: 'Custom domain',
  maintenance: 'Maintenance',
  public_site: 'Public site',
  online_booking: 'Online booking',
  pricing_rules: 'Pricing rules and discount codes',
  notification_templates: 'Notification wording',
} as const;

export type FeatureKey = keyof typeof FEATURES;
export const FEATURE_KEYS = Object.keys(FEATURES) as FeatureKey[];

/** A null limit means unlimited. */
export interface PlanLimits {
  maxUsers: number | null;
  maxBranches: number | null;
  maxStorageMb: number | null;
  maxBookingsPerMonth: number | null;
  /** How many business types (ready-made categories) the business may have. */
  maxBusinessTypes: number | null;
}

/** Money is always a decimal string such as "1999.00", never a float. */
export interface PlanInfo {
  id: string;
  key: string;
  name: string;
  description: string;
  currency: string;
  /** Null means priced by agreement. */
  monthlyPrice: string | null;
  annualPrice: string | null;
  trialDays: number;
  limits: PlanLimits;
  features: FeatureKey[];
  isPublic: boolean;
  isActive: boolean;
  sortOrder: number;
}

export interface SubscriptionInfo {
  id: string;
  status: SubscriptionStatus;
  interval: BillingInterval;
  plan: PlanInfo;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  trialEndsAt: string | null;
  cancelAtPeriodEnd: boolean;
  /** A downgrade that takes effect when the current period ends. */
  pendingPlan: { id: string; key: string; name: string } | null;
  pendingInterval: BillingInterval | null;
  extras: { users: number; branches: number; storageMb: number; businessTypes: number };
}

export interface UsageInfo {
  /** Members plus pending invitations: each holds a seat. */
  users: number;
  branches: number;
  /** Bookings created since the start of the current calendar month (UTC). */
  bookingsThisMonth: number;
  /** Bytes of stored files (documents, photographs, agreements). */
  storageBytes: number;
  /** Categories made from a business type (template). */
  businessTypes: number;
}

export interface BillingOverview {
  subscription: SubscriptionInfo;
  /** Plan limits plus purchased extras. */
  limits: PlanLimits;
  usage: UsageInfo;
  currency: string;
  /** Sum of unpaid balances on open invoices. */
  outstandingBalance: string;
}

export interface InvoiceLineInfo {
  description: string;
  quantity: number;
  unitAmount: string;
  amount: string;
}

export interface InvoicePaymentInfo {
  id: string;
  amount: string;
  method: SubscriptionPaymentMethod;
  reference: string | null;
  receivedAt: string;
}

export interface InvoiceInfo {
  id: string;
  number: string;
  status: InvoiceStatus;
  currency: string;
  periodStart: string;
  periodEnd: string;
  subtotal: string;
  taxRate: string;
  tax: string;
  total: string;
  amountPaid: string;
  balance: string;
  issuedAt: string;
  dueAt: string;
  paidAt: string | null;
  /** Open and past its due date. */
  overdue: boolean;
  lines: InvoiceLineInfo[];
  payments: InvoicePaymentInfo[];
  tenant: { id: string; name: string; slug: string };
}

// --- Organization -----------------------------------------------------------

export type BranchStatus = 'ACTIVE' | 'INACTIVE';

export interface BranchInfo {
  id: string;
  code: string;
  name: string;
  status: BranchStatus;
  isDefault: boolean;
  phone: string;
  email: string;
  addressLine: string;
  city: string;
  province: string;
  postalCode: string;
  /** Null means the business timezone. */
  timezone: string | null;
}

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** Opening hours per weekday in 24-hour "HH:MM". Null means closed. */
export type BusinessHours = Record<Weekday, { open: string; close: string } | null>;

export interface BusinessProfile {
  name: string;
  slug: string;
  currency: string;
  timezone: string;
  legalName: string;
  contactEmail: string;
  contactPhone: string;
  addressLine: string;
  city: string;
  province: string;
  postalCode: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  taxRegistrationNo: string;
  /** Percentage, for example "12.00". */
  taxRate: string;
  taxInclusive: boolean;
  businessHours: BusinessHours;
  bookingPolicy: string;
  rentalPolicy: string;
  cancellationPolicy: string;
  /** What must be paid before a booking is handed over. */
  handoverPayment: 'NONE' | 'DEPOSIT' | 'FULL';
}

/** How the business's staff stay signed in. Customers on the public site are not affected. */
export interface SignInRules {
  /** A new sign-in ends the person's other sessions. */
  singleSession: boolean;
  /** Seconds without using the app before staff are signed out. Null: never. */
  idleTimeoutSeconds: number | null;
}

/** A business that has not chosen keeps staff signed in for this long without use. */
export const DEFAULT_IDLE_TIMEOUT_SECONDS = 900;

/**
 * How often, at most, the app tells the server that someone is using it: a
 * third of the time-out, between 5 and 60 seconds. The server allows this much
 * (and a little more for the request itself) on top of the time-out, because
 * what it last heard can be that far behind.
 */
export function idleReportSeconds(idleTimeoutSeconds: number): number {
  return Math.min(60, Math.max(5, Math.floor(idleTimeoutSeconds / 3)));
}

/** The idle time-outs offered, in seconds. */
export const IDLE_TIMEOUT_CHOICES = [
  30, 60, 300, 600, 900, 1800, 3600, 7200, 14400, 28800,
] as const;

export interface HolidayInfo {
  id: string;
  /** Calendar date, "YYYY-MM-DD". */
  date: string;
  name: string;
  /** Null applies to every branch. */
  branchId: string | null;
}

// --- Platform administration --------------------------------------------------

export interface PlatformTenantSummary {
  id: string;
  slug: string;
  name: string;
  status: TenantStatus;
  createdAt: string;
  plan: { key: string; name: string } | null;
  subscriptionStatus: SubscriptionStatus | null;
  members: number;
}

export interface PlatformTenantDetail extends PlatformTenantSummary {
  currency: string;
  timezone: string;
  approvedAt: string | null;
  suspendedAt: string | null;
  suspensionReason: string | null;
  archivedAt: string | null;
  owners: { name: string; email: string }[];
  subscription: SubscriptionInfo | null;
  limits: PlanLimits | null;
  usage: UsageInfo;
  /** The ten most recent invoices. */
  invoices: InvoiceInfo[];
}

export interface PlatformDashboard {
  tenants: Record<TenantStatus, number>;
  subscriptions: Record<SubscriptionStatus, number>;
  /** Paying (ACTIVE or PAST_DUE) subscriptions normalised to one month. */
  monthlyRecurringRevenue: string;
  currency: string;
  openInvoices: { count: number; total: string };
  overdueInvoices: { count: number; total: string };
  recentTenants: PlatformTenantSummary[];
}

export interface PlatformSettings {
  /** When true, a new business waits in PENDING until an administrator approves it. */
  tenantApprovalRequired: boolean;
  /** Plan a new business starts its trial on. */
  defaultPlanKey: string;
  /** Days between issuing an invoice and its due date. */
  invoiceDueDays: number;
  /** Days past due before an unpaid subscription expires. */
  gracePeriodDays: number;
  /** Tax percentage added to subscription invoices, for example "12.00". */
  taxRate: string;
  /** Days an unpaid trial stays locked after it ends before the business is archived. */
  trialArchiveDays: number;
  /** Days an unpaid trial stays archived before the business is removed for good. */
  trialPurgeDays: number;
  /** When true, plan prices are shown marked as demo prices, not the final ones. */
  demoPrices: boolean;
  /**
   * Price of one extra main category for a month, for example "299.00"; a year
   * costs twelve times that. Null: extra categories are not sold, and a
   * business that needs more upgrades its plan.
   */
  extraCategoryPrice: string | null;
}

/** What visitors and businesses are told about the plan prices they see. */
export interface PricingNotice {
  demoPrices: boolean;
}

export interface BillingCycleResult {
  invoicesIssued: number;
  renewed: number;
  cancelled: number;
  markedPastDue: number;
  expired: number;
  /** Trials that ended unpaid and were locked. */
  trialsEnded: number;
  /** Locked trials that stayed unpaid and were archived. */
  trialsArchived: number;
  /** Archived unpaid trials removed for good. */
  trialsPurged: number;
}

export const SaasErrorCodes = {
  PLAN_LIMIT_REACHED: 'PLAN_LIMIT_REACHED',
  FEATURE_NOT_IN_PLAN: 'FEATURE_NOT_IN_PLAN',
  SUBSCRIPTION_INACTIVE: 'SUBSCRIPTION_INACTIVE',
  PLATFORM_ADMIN_REQUIRED: 'PLATFORM_ADMIN_REQUIRED',
  INVALID_STATE: 'INVALID_STATE',
  /** The route belongs to the hosted service and does not exist on a customer's own server. */
  NOT_AVAILABLE_ON_PREMISES: 'NOT_AVAILABLE_ON_PREMISES',
  /** The route is for licensed installations and does not exist on the hosted service. */
  ON_PREMISES_ONLY: 'ON_PREMISES_ONLY',
  LICENCE_REJECTED: 'LICENCE_REJECTED',
} as const;
