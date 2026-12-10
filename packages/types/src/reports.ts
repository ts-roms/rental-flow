import type { BookingStatus } from './bookings.js';
import type { AssetOperationalStatus } from './catalog.js';
import type { MaintenanceOverview } from './maintenance.js';
import type { FinanceSummary } from './payments.js';

/** Calendar dates in the business's time zone, both ends included, written "YYYY-MM-DD". */
export interface ReportDateRange {
  from: string;
  to: string;
}

/** Bookings whose period overlaps a range of dates. */
export interface BookingStatusCounts {
  /** Every booking, whatever its status. */
  total: number;
  /** Each status, zero when there are none. */
  byStatus: Record<BookingStatus, number>;
}

/**
 * The tenant dashboard's figures in one answer. Each section counts the same
 * records, by the same rules, as the page it summarises. A section is left out
 * when the caller's roles do not let them read what it counts.
 */
export interface DashboardStats {
  period: ReportDateRange;
  /** The stretch the period is compared with. */
  previousPeriod: ReportDateRange;
  /** The time zone the dates were read in: the business's own. */
  timezone: string;
  /** Needs `bookings.read`. */
  bookings?: {
    current: BookingStatusCounts;
    previous: BookingStatusCounts;
    /** Waiting to be confirmed, whenever they take place. */
    pending: number;
  };
  /** Needs `bookings.read`, like the request list. */
  customerRequests?: {
    /** Waiting for an answer. */
    open: number;
  };
  /** Needs `rentals.read`. Right now, whatever the period. */
  rentals?: {
    /** Out with customers. */
    active: number;
    /** Out and past their return time. */
    overdue: number;
  };
  /** Needs `inventory.read`. Individually tracked units right now, retired ones included. */
  assets?: {
    byStatus: Record<AssetOperationalStatus, number>;
  };
  /** Needs `maintenance.read`. The same figures as the maintenance overview. */
  maintenance?: MaintenanceOverview;
  /** Needs `finance.read`. The same figures as the finance summary, for both periods. */
  finance?: {
    current: FinanceSummary;
    previous: FinanceSummary;
  };
}
