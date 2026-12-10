import type { BookingStatus } from './bookings.js';
import type { AssetCondition, AssetOperationalStatus } from './catalog.js';

export interface PersonRef {
  id: string;
  name: string;
}

// --- Documents -------------------------------------------------------------------

export type DocumentKind =
  | 'CONTRACT'
  | 'RECEIPT'
  | 'INSPECTION_PHOTO'
  | 'CUSTOMER_DOCUMENT'
  | 'BOOKING_ATTACHMENT'
  | 'MAINTENANCE_PHOTO';

/** The kinds a person uploads. Contracts and receipts are written by the server. */
export type UploadKind = Exclude<DocumentKind, 'CONTRACT' | 'RECEIPT' | 'MAINTENANCE_PHOTO'>;

export type DocumentStatus = 'PENDING' | 'READY';

/** File types that may be uploaded. */
export const UPLOAD_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;
export type UploadMimeType = (typeof UPLOAD_MIME_TYPES)[number];

export interface DocumentInfo {
  id: string;
  kind: DocumentKind;
  status: DocumentStatus;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  uploadedBy: PersonRef | null;
}

/** Where to send a file. The link accepts one PUT of exactly this file and expires quickly. */
export interface UploadTicket {
  document: DocumentInfo;
  upload: {
    url: string;
    method: 'PUT';
    headers: Record<string, string>;
    expiresAt: string;
  };
}

/** A link that opens a private file for a short time. */
export interface DownloadLink {
  url: string;
  expiresAt: string;
  fileName: string;
  mimeType: string;
}

export interface DocumentDownloadInfo {
  id: string;
  user: PersonRef | null;
  createdAt: string;
}

export type CustomerDocumentType =
  'GOVERNMENT_ID' | 'DRIVERS_LICENSE' | 'PASSPORT' | 'PROOF_OF_ADDRESS' | 'OTHER';

export const CUSTOMER_DOCUMENT_TYPE_LABELS: Record<CustomerDocumentType, string> = {
  GOVERNMENT_ID: 'Government ID',
  DRIVERS_LICENSE: 'Driver’s licence',
  PASSPORT: 'Passport',
  PROOF_OF_ADDRESS: 'Proof of address',
  OTHER: 'Other',
};

export interface CustomerDocumentInfo {
  id: string;
  type: CustomerDocumentType;
  label: string;
  /** A reminder such as the last four characters. The full number is never stored. */
  referenceHint: string;
  /** A local date, `YYYY-MM-DD`. */
  expiresOn: string | null;
  expired: boolean;
  verifiedAt: string | null;
  verifiedBy: PersonRef | null;
  document: DocumentInfo;
}

// --- Rental agreements -------------------------------------------------------------

export interface ContractTemplateInfo {
  id: string;
  name: string;
  version: number;
  body: string;
  isActive: boolean;
  createdAt: string;
  createdBy: PersonRef | null;
  /** True for the built-in wording a business starts with. */
  isDefault: boolean;
}

/** The placeholders a template may use, written as `{{key}}`. */
export const CONTRACT_FIELDS = [
  { key: 'business.name', label: 'Business name' },
  { key: 'business.address', label: 'Business address' },
  { key: 'business.phone', label: 'Business phone' },
  { key: 'business.email', label: 'Business email' },
  { key: 'branch.name', label: 'Branch name' },
  { key: 'contract.number', label: 'Agreement number' },
  { key: 'contract.date', label: 'Date the agreement was issued' },
  { key: 'booking.reference', label: 'Booking reference' },
  { key: 'customer.name', label: 'Customer name' },
  { key: 'customer.email', label: 'Customer email' },
  { key: 'customer.phone', label: 'Customer phone' },
  { key: 'rental.start', label: 'Start of the rental' },
  { key: 'rental.end', label: 'End of the rental' },
  { key: 'items', label: 'What is rented, one line each' },
  { key: 'charges.total', label: 'Rental charges' },
  { key: 'deposit.total', label: 'Refundable deposit' },
  { key: 'total', label: 'Total to pay' },
  { key: 'lateFee', label: 'Late fee terms' },
] as const;
export type ContractFieldKey = (typeof CONTRACT_FIELDS)[number]['key'];

export type ContractStatus = 'ISSUED' | 'ACKNOWLEDGED' | 'VOID';

export const CONTRACT_STATUS_LABELS: Record<ContractStatus, string> = {
  ISSUED: 'Waiting for acknowledgment',
  ACKNOWLEDGED: 'Acknowledged',
  VOID: 'Replaced',
};

export type AcknowledgmentMethod = 'IN_PERSON' | 'REMOTE';

export interface ContractInfo {
  id: string;
  bookingId: string;
  number: string;
  status: ContractStatus;
  templateVersion: number;
  document: DocumentInfo;
  acknowledgedAt: string | null;
  /**
   * A record that the customer said they accept the agreement. It is not an
   * electronic signature in the legal sense.
   */
  acknowledgment: {
    signerName: string;
    method: AcknowledgmentMethod;
    note: string;
    recordedBy: PersonRef | null;
  } | null;
  signatureProvider: string;
  createdAt: string;
  createdBy: PersonRef | null;
}

// --- Rentals -----------------------------------------------------------------------

export type RentalStatus = 'ACTIVE' | 'RETURNED';

export const RENTAL_STATUS_LABELS: Record<RentalStatus, string> = {
  ACTIVE: 'Out',
  RETURNED: 'Returned',
};

/** What was noted about a unit at hand-over or return. All optional. */
export interface Readings {
  odometer?: number;
  fuelPercent?: number;
  accessories?: string[];
  notes?: string;
}

export type RentalUnitKind = 'ASSET' | 'RESOURCE' | 'QUANTITY';

export interface RentalItemInfo {
  id: string;
  bookingItemId: string;
  kind: RentalUnitKind;
  product: { id: string; name: string };
  variant: { id: string; name: string } | null;
  asset: { id: string; assetTag: string } | null;
  resource: { id: string; name: string } | null;
  /** What to call the unit: the asset tag, the resource name, or the product. */
  label: string;
  quantity: number;
  quantityDamaged: number;
  quantityMissing: number;
  outReadings: Readings;
  inReadings: Readings | null;
  outCondition: AssetCondition | null;
  inCondition: AssetCondition | null;
}

export type InspectionType = 'CHECK_OUT' | 'CHECK_IN';
export type InspectionResult = 'OK' | 'ISSUE' | 'NOT_APPLICABLE';

export const INSPECTION_RESULT_LABELS: Record<InspectionResult, string> = {
  OK: 'OK',
  ISSUE: 'Problem',
  NOT_APPLICABLE: 'Not applicable',
};

export type DamageSeverity = 'MINOR' | 'MODERATE' | 'MAJOR' | 'TOTAL_LOSS';

export const DAMAGE_SEVERITY_LABELS: Record<DamageSeverity, string> = {
  MINOR: 'Minor',
  MODERATE: 'Moderate',
  MAJOR: 'Major',
  TOTAL_LOSS: 'Total loss',
};

export type RentalChargeType = 'EXTENSION' | 'LATE_FEE' | 'DAMAGE' | 'MISSING_ITEM' | 'SERVICE';

export const RENTAL_CHARGE_TYPE_LABELS: Record<RentalChargeType, string> = {
  EXTENSION: 'Extension',
  LATE_FEE: 'Late fee',
  DAMAGE: 'Damage',
  MISSING_ITEM: 'Missing item',
  SERVICE: 'Additional service',
};

export type RentalChargeStatus = 'PENDING' | 'WAIVED';

export interface RentalChargeInfo {
  id: string;
  type: RentalChargeType;
  description: string;
  amount: string;
  status: RentalChargeStatus;
  waivedReason: string;
  createdAt: string;
  createdBy: PersonRef | null;
}

export interface DamageInfo {
  id: string;
  severity: DamageSeverity;
  description: string;
  estimatedCost: string | null;
  status: 'REPORTED' | 'RESOLVED';
  asset: { id: string; assetTag: string } | null;
  charge: { id: string; amount: string; status: RentalChargeStatus } | null;
}

export interface InspectionInfo {
  id: string;
  type: InspectionType;
  rentalItemId: string;
  /** The unit inspected, as on the rental item. */
  label: string;
  condition: AssetCondition | null;
  notes: string;
  performedAt: string;
  performedBy: PersonRef | null;
  items: { label: string; result: InspectionResult; notes: string }[];
  photos: DocumentInfo[];
  damages: DamageInfo[];
}

export interface RentalExtensionInfo {
  id: string;
  previousDueAt: string;
  newDueAt: string;
  priceDelta: string;
  reason: string;
  createdAt: string;
  createdBy: PersonRef | null;
}

export interface RentalSummary {
  id: string;
  booking: { id: string; reference: string; status: BookingStatus };
  customer: { id: string; displayName: string };
  branch: { id: string; name: string };
  status: RentalStatus;
  /** Still out after the time it was due back. */
  overdue: boolean;
  checkedOutAt: string;
  dueAt: string;
  returnedAt: string | null;
  itemSummary: string;
  /** The branch's time zone, for showing the times. */
  timezone: string;
  currency: string;
  /** Charges added during the rental that are still owed. */
  chargesOutstanding: string;
}

export type RentalAction = 'check_in' | 'extend' | 'add_charge' | 'waive_charge';

export interface RentalDetail extends RentalSummary {
  customerContact: { email: string | null; phone: string };
  withoutContract: boolean;
  checkOutNotes: string;
  checkInNotes: string;
  checkedOutBy: PersonRef | null;
  checkedInBy: PersonRef | null;
  items: RentalItemInfo[];
  inspections: InspectionInfo[];
  charges: RentalChargeInfo[];
  extensions: RentalExtensionInfo[];
  contract: ContractInfo | null;
  /** The price fixed when the booking was made: charges plus deposit. */
  bookingTotal: string;
  bookingDeposit: string;
  actions: RentalAction[];
}

/** One unit a booking holds, as the rental desk needs to see it before hand-over. */
export interface CheckOutUnit {
  allocationId: string;
  bookingItemId: string;
  kind: RentalUnitKind;
  product: { id: string; name: string };
  variant: { id: string; name: string } | null;
  asset: {
    id: string;
    assetTag: string;
    condition: AssetCondition;
    operationalStatus: AssetOperationalStatus;
  } | null;
  resource: { id: string; name: string } | null;
  label: string;
  quantity: number;
}

/** Everything to check before handing a booking over, and whether it may go ahead. */
export interface CheckOutReadiness {
  booking: {
    id: string;
    reference: string;
    status: BookingStatus;
    startsAt: string;
    endsAt: string;
    timezone: string;
    branch: { id: string; name: string };
    totalAmount: string;
    depositAmount: string;
    currency: string;
  };
  customer: {
    id: string;
    displayName: string;
    email: string | null;
    phone: string;
    documents: CustomerDocumentInfo[];
  };
  contract: ContractInfo | null;
  units: CheckOutUnit[];
  /** Reasons the hand-over cannot happen. Empty when it can. */
  problems: string[];
  /**
   * What the business asks to be paid before hand-over and is not yet.
   * Stops the hand-over unless a manager lets it go ahead.
   */
  paymentProblems: string[];
  /** Things worth a look that do not stop the hand-over. */
  warnings: string[];
  /** True when the only thing missing is an acknowledged agreement. */
  needsContract: boolean;
}

/** What returning now (or at a given time) would cost in late fees. */
export interface ReturnPreview {
  dueAt: string;
  returnedAt: string;
  lateMinutes: number;
  lateFee: string;
  lines: { rentalItemId: string; label: string; amount: string }[];
  currency: string;
}

export const RentalErrorCodes = {
  NOT_READY: 'NOT_READY',
  INVALID_STATUS: 'INVALID_STATUS',
  STORAGE_UNAVAILABLE: 'STORAGE_UNAVAILABLE',
  UPLOAD_INCOMPLETE: 'UPLOAD_INCOMPLETE',
} as const;
