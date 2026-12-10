import type { InventoryModel } from './catalog.js';
import type { PricingSnapshot } from './pricing.js';

// --- Customers -----------------------------------------------------------------

export type CustomerType = 'INDIVIDUAL' | 'COMPANY';
export type CustomerStatus = 'ACTIVE' | 'BLOCKED' | 'ARCHIVED';

export const CUSTOMER_STATUS_LABELS: Record<CustomerStatus, string> = {
  ACTIVE: 'Active',
  BLOCKED: 'Blocked',
  ARCHIVED: 'Archived',
};

export interface CustomerInfo {
  id: string;
  type: CustomerType;
  firstName: string;
  lastName: string;
  companyName: string;
  /** The name to show: the company for a company, otherwise the person. */
  displayName: string;
  email: string | null;
  phone: string;
  /** The customer group used by customer pricing rules. */
  groupTag: string | null;
  status: CustomerStatus;
  notes: string;
  createdAt: string;
}

// --- Bookings --------------------------------------------------------------------

export type BookingStatus =
  | 'DRAFT'
  | 'PENDING'
  | 'CONFIRMED'
  | 'CHECKED_OUT'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'NO_SHOW';

export const BOOKING_STATUSES: readonly BookingStatus[] = [
  'DRAFT',
  'PENDING',
  'CONFIRMED',
  'CHECKED_OUT',
  'COMPLETED',
  'CANCELLED',
  'REJECTED',
  'EXPIRED',
  'NO_SHOW',
];

export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  DRAFT: 'Draft',
  PENDING: 'Pending',
  CONFIRMED: 'Confirmed',
  CHECKED_OUT: 'Checked out',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  REJECTED: 'Rejected',
  EXPIRED: 'Expired',
  NO_SHOW: 'No-show',
};

/** Statuses in which a booking keeps its units out of availability. */
export const HOLDING_STATUSES: readonly BookingStatus[] = ['PENDING', 'CONFIRMED', 'CHECKED_OUT'];

export type BookingChannel = 'ONLINE' | 'STAFF' | 'WALK_IN' | 'API';

export const BOOKING_CHANNEL_LABELS: Record<BookingChannel, string> = {
  ONLINE: 'Online',
  STAFF: 'Staff',
  WALK_IN: 'Walk-in',
  API: 'API',
};

export type AllocationKind = 'ASSET' | 'RESOURCE' | 'QUANTITY' | 'BLOCK';

/** A unit set aside for a booking item. */
export interface AllocationInfo {
  id: string;
  kind: AllocationKind;
  /** The asset tag, the resource name, or "n units" for counted stock. */
  label: string;
  assetId: string | null;
  resourceId: string | null;
  quantity: number;
  /** The time kept free, buffers included. */
  startsAt: string;
  endsAt: string;
  active: boolean;
}

export interface BookingItemInfo {
  id: string;
  product: { id: string; name: string; inventoryModel: InventoryModel };
  variant: { id: string; name: string } | null;
  quantity: number;
  startsAt: string;
  endsAt: string;
  rentalCharges: string;
  depositAmount: string;
  totalAmount: string;
  /** The price this item was booked at. It does not change when prices change later. */
  pricing: PricingSnapshot;
  allocations: AllocationInfo[];
}

export interface BookingSummary {
  id: string;
  reference: string;
  status: BookingStatus;
  channel: BookingChannel;
  customer: { id: string; displayName: string };
  branch: { id: string; name: string };
  startsAt: string;
  endsAt: string;
  /** The branch's timezone, for showing the period. */
  timezone: string;
  currency: string;
  totalAmount: string;
  /** Product names with quantities, such as "Toyota Vios, Child seat × 2". */
  itemSummary: string;
  holdExpiresAt: string | null;
  recurrenceId: string | null;
  createdAt: string;
}

export interface BookingHistoryEntry {
  id: string;
  fromStatus: BookingStatus | null;
  toStatus: BookingStatus;
  actor: { id: string; name: string } | null;
  reason: string;
  createdAt: string;
}

export interface BookingNoteInfo {
  id: string;
  author: { id: string; name: string } | null;
  body: string;
  createdAt: string;
}

export interface BookingDetail extends BookingSummary {
  customerContact: { email: string | null; phone: string };
  rentalCharges: string;
  depositAmount: string;
  discountCode: string | null;
  customerNote: string;
  cancellationReason: string;
  confirmedAt: string | null;
  closedAt: string | null;
  items: BookingItemInfo[];
  history: BookingHistoryEntry[];
  notes: BookingNoteInfo[];
  /** What can be done to the booking in its current status. */
  actions: BookingAction[];
  /** Other bookings of the same repeating series. */
  series: { id: string; reference: string; startsAt: string; status: BookingStatus }[];
}

export type BookingAction = 'confirm' | 'reject' | 'cancel' | 'no_show' | 'reschedule';

// --- Availability ----------------------------------------------------------------

export interface AvailabilityUnit {
  id: string;
  label: string;
  free: boolean;
}

export interface AvailabilityInfo {
  product: { id: string; name: string; inventoryModel: InventoryModel };
  branch: { id: string; name: string };
  startsAt: string;
  endsAt: string;
  /** The time that would be kept free, buffers included. */
  blockedFrom: string;
  blockedUntil: string;
  /** Units that could be rented at all: working assets, active resources, rentable stock. */
  total: number;
  /** Units free for the whole period. */
  available: number;
  requested: number;
  canBook: boolean;
  /** Each asset or resource. Empty for counted stock. */
  units: AvailabilityUnit[];
  /** Reasons the period does not fit the opening times of the resources. */
  scheduleIssues: string[];
}

export interface SlotInfo {
  startsAt: string;
  endsAt: string;
  free: boolean;
}

export interface ResourceSlots {
  resource: { id: string; name: string };
  slots: SlotInfo[];
}

export interface DaySlots {
  date: string;
  timezone: string;
  resources: ResourceSlots[];
}

export interface TimelineEntry {
  allocationId: string;
  kind: AllocationKind;
  startsAt: string;
  endsAt: string;
  quantity: number;
  /** Null for a block. */
  booking: {
    id: string;
    reference: string;
    status: BookingStatus;
    customerName: string;
  } | null;
  /** Why the time is blocked, for a block. */
  reason: string;
}

export interface TimelineRow {
  /** The asset, resource, or stock balance. */
  id: string;
  kind: 'ASSET' | 'RESOURCE' | 'STOCK';
  label: string;
  product: { id: string; name: string };
  /** Units held, for counted stock. One otherwise. */
  capacity: number;
  entries: TimelineEntry[];
}

export interface TimelineInfo {
  from: string;
  to: string;
  timezone: string;
  rows: TimelineRow[];
}

export interface BlockInfo {
  id: string;
  target: { kind: 'ASSET' | 'RESOURCE'; id: string; label: string };
  branch: { id: string; name: string };
  startsAt: string;
  endsAt: string;
  reason: string;
  createdAt: string;
}

export const BookingErrorCodes = {
  /** The units asked for are not free for the period. */
  NOT_AVAILABLE: 'NOT_AVAILABLE',
  /** The booking is not in a status that allows this. */
  INVALID_STATUS: 'INVALID_STATUS',
  /** The period breaks the rental rules. */
  RULES_BROKEN: 'RULES_BROKEN',
} as const;
