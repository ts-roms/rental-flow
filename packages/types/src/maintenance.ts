import type { AssetCondition } from './catalog.js';

export type MaintenancePriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
export type MaintenanceRequestStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'REJECTED';
export type MaintenanceSource = 'MANUAL' | 'DAMAGE_REPORT' | 'SCHEDULE';
export type WorkOrderType = 'REPAIR' | 'PREVENTIVE' | 'INSPECTION' | 'CLEANING';
export type WorkOrderStatus = 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type WorkOrderOutcome = 'RETURNED_TO_SERVICE' | 'STILL_OUT_OF_SERVICE' | 'RETIRED';
export type MaintenanceCostType = 'LABOR' | 'PARTS' | 'EXTERNAL' | 'OTHER';
export type MaintenancePhotoStage = 'BEFORE' | 'AFTER';

export const MAINTENANCE_PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAINTENANCE_PHOTOS_PER_ORDER = 20;

/** The asset or resource the maintenance is about. */
export interface MaintenanceUnit {
  kind: 'ASSET' | 'RESOURCE';
  id: string;
  /** Asset tag, or resource name. */
  label: string;
  productId: string;
  productName: string;
  /** The unit's own status: an asset's operational status, or a resource's status. */
  status: string;
}

export interface MaintenancePerson {
  id: string;
  name: string;
}

export interface MaintenanceRequestInfo {
  id: string;
  number: string;
  branch: { id: string; name: string };
  unit: MaintenanceUnit;
  source: MaintenanceSource;
  damageReportId: string | null;
  title: string;
  description: string;
  priority: MaintenancePriority;
  status: MaintenanceRequestStatus;
  resolution: string;
  reportedBy: MaintenancePerson | null;
  closedBy: MaintenancePerson | null;
  closedAt: string | null;
  workOrders: { id: string; number: string; status: WorkOrderStatus }[];
  createdAt: string;
}

export interface WorkOrderSummary {
  id: string;
  number: string;
  branch: { id: string; name: string };
  timezone: string;
  unit: MaintenanceUnit;
  type: WorkOrderType;
  status: WorkOrderStatus;
  priority: MaintenancePriority;
  title: string;
  outOfService: boolean;
  /**
   * True when the work takes the unit out of service but the planned time
   * could not be kept free, because the unit is booked then.
   */
  notReserved: boolean;
  assignedTo: MaintenancePerson | null;
  plannedStart: string;
  plannedEnd: string;
  startedAt: string | null;
  completedAt: string | null;
  outcome: WorkOrderOutcome | null;
  totalCost: string;
  currency: string;
  createdAt: string;
}

export interface MaintenanceCostInfo {
  id: string;
  type: MaintenanceCostType;
  description: string;
  amount: string;
  createdBy: MaintenancePerson | null;
  createdAt: string;
}

export interface MaintenancePhotoInfo {
  id: string;
  stage: MaintenancePhotoStage;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface MaintenancePhotoTicket {
  photoId: string;
  upload: { url: string; method: 'PUT'; headers: Record<string, string>; expiresAt: string };
}

/** A booking that will need this unit soon. */
export interface UnitBooking {
  bookingId: string;
  reference: string;
  customerName: string;
  startsAt: string;
  endsAt: string;
}

export interface WorkOrderDetail extends WorkOrderSummary {
  instructions: string;
  workDone: string;
  cancelReason: string;
  conditionAfter: AssetCondition | null;
  request: { id: string; number: string; title: string } | null;
  schedule: { id: string; title: string } | null;
  createdBy: MaintenancePerson | null;
  completedBy: MaintenancePerson | null;
  costs: MaintenanceCostInfo[];
  photos: MaintenancePhotoInfo[];
  /** Minutes the unit was out of service for this work, once it has started. */
  downtimeMinutes: number | null;
  /** Bookings that need the unit in the next 30 days. */
  upcomingBookings: UnitBooking[];
}

export interface MaintenanceScheduleInfo {
  id: string;
  unit: MaintenanceUnit;
  branch: { id: string; name: string };
  title: string;
  instructions: string;
  type: WorkOrderType;
  intervalDays: number;
  durationMinutes: number;
  outOfService: boolean;
  leadDays: number;
  /** YYYY-MM-DD */
  nextDueOn: string;
  lastDoneOn: string | null;
  active: boolean;
  /** The work order raised for the coming due date, if there is one. */
  openWorkOrder: { id: string; number: string; status: WorkOrderStatus } | null;
  createdAt: string;
}

export interface MaintenanceOverview {
  openRequests: number;
  scheduled: number;
  inProgress: number;
  /** Not finished although the planned end has passed. */
  overdue: number;
  unitsOutOfService: number;
  /** Spent on work orders completed in the current calendar month. */
  costThisMonth: string;
  currency: string;
}

/** Everything that was done to one unit, newest first. */
export interface UnitMaintenanceHistory {
  unit: MaintenanceUnit;
  workOrders: WorkOrderSummary[];
  totalCost: string;
  totalDowntimeMinutes: number;
  currency: string;
}

export const MaintenanceErrorCodes = {
  UNIT_BOOKED: 'MAINTENANCE_UNIT_BOOKED',
  UNIT_BUSY: 'MAINTENANCE_UNIT_BUSY',
  WRONG_STATUS: 'MAINTENANCE_WRONG_STATUS',
  UPLOAD_INCOMPLETE: 'MAINTENANCE_UPLOAD_INCOMPLETE',
} as const;
