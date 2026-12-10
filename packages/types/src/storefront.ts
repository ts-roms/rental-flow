import type { BookingChannel, BookingStatus } from './bookings.js';
import type { InventoryModel } from './catalog.js';
import type {
  DepositMovementType,
  PaymentMethod,
  PaymentStatus,
  RefundStatus,
} from './payments.js';
import type { AddOnPricingType, CancellationTier, PriceBreakdown, RateUnit } from './pricing.js';
import type { ContractStatus, RentalChargeType, RentalStatus } from './rentals.js';
import type { BusinessHours } from './saas.js';

// --- Pictures ----------------------------------------------------------------------

export type StoreImageKind = 'LOGO' | 'BANNER' | 'PRODUCT';

export const STORE_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type StoreImageMimeType = (typeof STORE_IMAGE_MIME_TYPES)[number];

/** Pictures are shown to the public, so they are kept small. */
export const STORE_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const STORE_IMAGES_PER_PRODUCT = 8;

export interface StoreImageInfo {
  id: string;
  kind: StoreImageKind;
  productId: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  altText: string;
  sortOrder: number;
  /** Path under the API, such as "/api/v1/store/acme/images/…". Anyone may open it. */
  path: string;
  createdAt: string;
}

export interface StoreImageTicket {
  image: StoreImageInfo;
  upload: { url: string; method: 'PUT'; headers: Record<string, string>; expiresAt: string };
}

// --- What the business sets up -----------------------------------------------------

export interface StorefrontChecklistItem {
  key: 'products' | 'rates' | 'contact' | 'policies' | 'logo';
  label: string;
  done: boolean;
  /** True when the site cannot take bookings without it. */
  required: boolean;
}

export interface StorefrontSettings {
  slug: string;
  /** Whether the public site is shown at all. */
  enabled: boolean;
  tagline: string;
  about: string;
  /** Whether customers can book on the site, or only browse it. */
  onlineBookingEnabled: boolean;
  /** How long an online booking holds its units while it waits for staff. */
  onlineHoldMinutes: number;
  /** Shown to customers who owe money: where and how to pay. */
  paymentInstructions: string;
  logo: StoreImageInfo | null;
  banner: StoreImageInfo | null;
  /** Products customers can see: active, with a price. */
  visibleProducts: number;
  checklist: StorefrontChecklistItem[];
}

export interface TenantDomainInfo {
  id: string;
  domain: string;
  verified: boolean;
  verifiedAt: string | null;
  lastCheckedAt: string | null;
  /** Why the last check did not pass. Empty when it passed or never ran. */
  lastCheckError: string;
  /** The DNS record that proves the business controls the domain. */
  record: { type: 'TXT'; name: string; value: string };
  createdAt: string;
}

// --- The public site ---------------------------------------------------------------

export interface StoreBranch {
  id: string;
  name: string;
  addressLine: string;
  city: string;
  province: string;
  phone: string;
  timezone: string;
}

export interface StoreCategory {
  id: string;
  slug: string;
  name: string;
  description: string;
  parentId: string | null;
  /** Visible products directly in this category. */
  productCount: number;
}

/** Everything a visitor may know about a business. Nothing here is private. */
export interface StoreInfo {
  slug: string;
  name: string;
  tagline: string;
  about: string;
  currency: string;
  timezone: string;
  contactEmail: string;
  contactPhone: string;
  addressLine: string;
  city: string;
  province: string;
  businessHours: BusinessHours;
  bookingPolicy: string;
  rentalPolicy: string;
  cancellationPolicy: string;
  logoPath: string | null;
  bannerPath: string | null;
  /** Customers can book here. False means browse only. */
  onlineBooking: boolean;
  /** Customers can pay through a gateway. False means the business's own instructions apply. */
  onlinePayment: boolean;
  branches: StoreBranch[];
  categories: StoreCategory[];
}

export interface StorePrice {
  unit: RateUnit;
  amount: string;
}

export interface StoreProductCard {
  id: string;
  slug: string;
  name: string;
  /** The start of the description, for a card. */
  summary: string;
  category: { id: string; slug: string; name: string };
  inventoryModel: InventoryModel;
  imagePath: string | null;
  /** The lowest rate. Null when the product has no price and cannot be booked. */
  fromPrice: StorePrice | null;
}

export interface StoreAttribute {
  label: string;
  /** Ready to show, unit included. */
  value: string;
}

export interface StoreAddOn {
  id: string;
  name: string;
  description: string;
  pricingType: AddOnPricingType;
  /** A price, or a percentage when `pricingType` is PERCENT. */
  amount: string;
  /** Added to every booking; the customer cannot leave it out. */
  mandatory: boolean;
}

export interface StoreProductRules {
  minDurationMinutes: number | null;
  maxDurationMinutes: number | null;
  durationStepMinutes: number | null;
  minLeadMinutes: number | null;
  maxAdvanceDays: number | null;
  withinBusinessHours: boolean;
  extensionAllowed: boolean;
  cancellationTiers: CancellationTier[];
}

export interface StoreProductDetail extends StoreProductCard {
  description: string;
  attributes: StoreAttribute[];
  variants: { id: string; name: string }[];
  images: { id: string; path: string; altText: string }[];
  /** Rates that apply everywhere. A branch may charge differently: the quote is what counts. */
  prices: StorePrice[];
  addOns: StoreAddOn[];
  /** Branches that have this product to rent. */
  branches: StoreBranch[];
  rules: StoreProductRules;
}

export interface StoreAvailability {
  productId: string;
  branchId: string;
  startsAt: string;
  endsAt: string;
  requested: number;
  canBook: boolean;
  /** How many are free, capped so stock levels are not given away. */
  available: number;
  /** Why not, in words a customer can act on. Empty when it can be booked. */
  reasons: string[];
}

export interface StoreDayAvailability {
  /** Calendar date at the branch, "YYYY-MM-DD". */
  date: string;
  status: 'FREE' | 'LIMITED' | 'FULL' | 'CLOSED' | 'PAST';
}

export interface StoreCalendar {
  productId: string;
  branchId: string;
  timezone: string;
  /** "YYYY-MM". */
  month: string;
  days: StoreDayAvailability[];
}

export interface StoreSlot {
  startsAt: string;
  endsAt: string;
  /** How many courts or rooms are free for this slot. */
  free: number;
}

export interface StoreDaySlots {
  productId: string;
  branchId: string;
  date: string;
  timezone: string;
  /** Why nothing can be booked on this day. Null when the day is open. */
  closedReason: string | null;
  slotMinutes: number;
  slots: StoreSlot[];
}

/** A price for a visitor. The same calculation staff see, without what is internal. */
export interface StoreQuote {
  product: { id: string; name: string };
  variant: { id: string; name: string } | null;
  branch: { id: string; name: string };
  start: string;
  end: string;
  timezone: string;
  breakdown: PriceBreakdown;
  /** Rules the period breaks. A booking would be refused for these. */
  issues: { code: string; message: string }[];
  discountCodeMessage: string | null;
}

// --- The customer's own account ------------------------------------------------------

export interface PortalAddress {
  id: string;
  label: string;
  addressLine: string;
  city: string;
  province: string;
  postalCode: string;
  country: string;
  isDefault: boolean;
}

export interface PortalProfile {
  id: string;
  firstName: string;
  lastName: string;
  companyName: string;
  email: string;
  phone: string;
  /** The business has stopped this customer from booking. */
  blocked: boolean;
  /** Whether the customer wants reminders by email and by text message. */
  notifyEmail: boolean;
  notifySms: boolean;
  addresses: PortalAddress[];
}

export type PortalJoinState =
  /** No customer record here yet; one can be made. */
  | 'NEW'
  /** The business already has a record with this email; confirm the email to claim it. */
  | 'VERIFY_EMAIL';

/** Who is signed in, as this business sees them. */
export interface PortalSession {
  store: { slug: string; name: string };
  user: { email: string; firstName: string; lastName: string; emailVerified: boolean };
  /** Null until the signed-in person has a customer record with this business. */
  customer: PortalProfile | null;
  join: PortalJoinState | null;
  /** Why this person cannot book right now. Null when they can. */
  cannotBookReason: string | null;
}

export interface PortalBookingSummary {
  id: string;
  reference: string;
  status: BookingStatus;
  channel: BookingChannel;
  branch: { id: string; name: string };
  startsAt: string;
  endsAt: string;
  timezone: string;
  currency: string;
  totalAmount: string;
  /** Still to pay, deposit included. */
  outstanding: string;
  itemSummary: string;
  /** When an unconfirmed booking stops holding its units. */
  holdExpiresAt: string | null;
  createdAt: string;
}

export interface PortalBookingItem {
  id: string;
  product: { id: string; slug: string; name: string };
  variant: { id: string; name: string } | null;
  quantity: number;
  rentalCharges: string;
  depositAmount: string;
  totalAmount: string;
  breakdown: PriceBreakdown;
}

export interface PortalPayment {
  id: string;
  method: PaymentMethod;
  status: PaymentStatus;
  amount: string;
  refundedAmount: string;
  receivedAt: string | null;
  createdAt: string;
  /** The receipt's document, once one has been issued. */
  receipt: { documentId: string; number: string } | null;
}

export interface PortalRefund {
  id: string;
  status: RefundStatus;
  amount: string;
  method: PaymentMethod;
  /** True when it is deposit coming back, not a payment being reversed. */
  ofDeposit: boolean;
  createdAt: string;
}

export interface PortalCharge {
  id: string;
  type: RentalChargeType;
  description: string;
  amount: string;
  paid: string;
  outstanding: string;
}

export interface PortalMoney {
  currency: string;
  charges: { due: string; paid: string; outstanding: string };
  deposit: {
    required: string;
    collected: string;
    deducted: string;
    refunded: string;
    held: string;
    outstanding: string;
  };
  extraCharges: PortalCharge[];
  totalDue: string;
  totalPaid: string;
  totalOutstanding: string;
  /** Recorded by the business but not confirmed yet. */
  pendingPayments: string;
  payments: PortalPayment[];
  refunds: PortalRefund[];
  depositHistory: { id: string; type: DepositMovementType; amount: string; createdAt: string }[];
}

export interface PortalRental {
  status: RentalStatus;
  checkedOutAt: string;
  dueAt: string;
  returnedAt: string | null;
  overdue: boolean;
  extensions: { id: string; previousDueAt: string; newDueAt: string; createdAt: string }[];
}

export interface PortalContract {
  id: string;
  number: string;
  status: ContractStatus;
  documentId: string;
  issuedAt: string;
  acknowledgedAt: string | null;
}

export type PortalBookingAction =
  'cancel' | 'request_cancellation' | 'request_reschedule' | 'request_extension' | 'pay_online';

export interface PortalBookingDetail extends PortalBookingSummary {
  customerNote: string;
  cancellationReason: string;
  rentalCharges: string;
  depositAmount: string;
  items: PortalBookingItem[];
  /** Status changes, without who at the business made them. */
  history: { status: BookingStatus; at: string }[];
  money: PortalMoney;
  rental: PortalRental | null;
  contracts: PortalContract[];
  requests: PortalRequest[];
  /** How to pay what is owed, in the business's words. */
  paymentInstructions: string;
  actions: PortalBookingAction[];
}

export type CustomerRequestType = 'CANCELLATION' | 'RESCHEDULE' | 'EXTENSION' | 'SUPPORT';
export type CustomerRequestStatus = 'OPEN' | 'RESOLVED' | 'DECLINED' | 'WITHDRAWN';

export const CUSTOMER_REQUEST_TYPE_LABELS: Record<CustomerRequestType, string> = {
  CANCELLATION: 'Cancellation',
  RESCHEDULE: 'Change of dates',
  EXTENSION: 'Extension',
  SUPPORT: 'Question',
};

export const CUSTOMER_REQUEST_STATUS_LABELS: Record<CustomerRequestStatus, string> = {
  OPEN: 'Waiting for an answer',
  RESOLVED: 'Done',
  DECLINED: 'Declined',
  WITHDRAWN: 'Withdrawn',
};

export interface PortalRequest {
  id: string;
  type: CustomerRequestType;
  status: CustomerRequestStatus;
  booking: { id: string; reference: string } | null;
  message: string;
  requestedStartsAt: string | null;
  requestedEndsAt: string | null;
  /** The business's answer. */
  response: string;
  handledAt: string | null;
  createdAt: string;
}

/** A request as staff see it. */
export interface CustomerRequestInfo extends PortalRequest {
  customer: { id: string; displayName: string; email: string | null; phone: string };
  bookingStatus: BookingStatus | null;
  /** The booking's branch timezone, or the business's. */
  timezone: string;
  handledBy: { id: string; name: string } | null;
}

export interface PortalDashboard {
  upcoming: PortalBookingSummary[];
  active: PortalBookingSummary[];
  /** Owed across every booking that is not closed without charge. */
  totalOutstanding: string;
  currency: string;
  openRequests: number;
}

/** Where to send the customer to pay, when a gateway is set up. */
export interface PortalCheckout {
  paymentId: string;
  amount: string;
  currency: string;
  checkoutUrl: string | null;
  /** True when the gateway is a stand-in that moves no money. */
  sandbox: boolean;
}

export const StorefrontErrorCodes = {
  /** No public site at this address: unknown, switched off, or the business is not active. */
  STORE_NOT_FOUND: 'STORE_NOT_FOUND',
  /** The site is for browsing only. */
  ONLINE_BOOKING_OFF: 'ONLINE_BOOKING_OFF',
  /** The signed-in person has no customer record with this business yet. */
  CUSTOMER_PROFILE_REQUIRED: 'CUSTOMER_PROFILE_REQUIRED',
  /** The email address must be confirmed first. */
  EMAIL_NOT_VERIFIED: 'EMAIL_NOT_VERIFIED',
  /** The business has blocked this customer. */
  CUSTOMER_BLOCKED: 'CUSTOMER_BLOCKED',
  /** The domain is already in use, here or by another business. */
  DOMAIN_TAKEN: 'DOMAIN_TAKEN',
  DOMAIN_NOT_VERIFIED: 'DOMAIN_NOT_VERIFIED',
  /** Too many bookings waiting for an answer. */
  TOO_MANY_PENDING: 'TOO_MANY_PENDING',
} as const;
