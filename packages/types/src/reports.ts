import type { BookingChannel, BookingStatus } from './bookings.js';
import type { AssetOperationalStatus, InventoryModel } from './catalog.js';
import type { MaintenanceOverview } from './maintenance.js';
import type { FinanceSummary } from './payments.js';

// --- The dashboard: every figure in one answer -------------------------------------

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

// --- Reports -------------------------------------------------------------------------

/** The period and place a report covers, as it was understood. */
export interface ReportScope {
  /** Calendar dates in the business timezone, both included. */
  from: string;
  to: string;
  timezone: string;
  currency: string;
  branchId: string | null;
  categoryId: string | null;
  inventoryModel: InventoryModel | null;
}

/** A count with the money that goes with it. Amounts are decimal strings. */
export interface CountAndValue {
  count: number;
  value: string;
}

/**
 * The first screen. Each block is null when the person asking may not see the
 * records it is counted from.
 */
export interface DashboardMetrics {
  asOf: string;
  timezone: string;
  currency: string;
  bookings: {
    /** Created this calendar month. */
    thisMonth: number;
    /** Waiting to be confirmed. */
    pending: number;
    /** Confirmed and not yet started. */
    upcoming: number;
    startingToday: number;
  } | null;
  rentals: { active: number; overdue: number; dueToday: number } | null;
  customers: { total: number; newThisMonth: number } | null;
  money: {
    /** Income recognised this month, net of refunds and tax. */
    revenueThisMonth: string;
    collectedToday: string;
    /** Owed right now on confirmed, active and completed bookings. */
    pendingPayments: string;
    depositsHeld: string;
  } | null;
  inventory: {
    /** Assets not retired, plus active resources. */
    units: number;
    /** Out with a customer or in use right now. */
    inUse: number;
    outOfService: number;
    /** inUse as a share of units, 0 to 100, one decimal. */
    utilizationPercent: string;
  } | null;
  maintenance: { openWorkOrders: number; overdue: number } | null;
  /** Per branch, for the branches this person can reach. Null without booking access. */
  branches:
    | {
        id: string;
        name: string;
        bookingsThisMonth: number;
        activeRentals: number;
        /** Null without access to financial figures. */
        revenueThisMonth: string | null;
      }[]
    | null;
}

export interface BookingsReport {
  scope: ReportScope;
  /** Bookings created in the period. */
  created: number;
  /** Of those, the ones that were confirmed (now confirmed, out, completed or a no-show). */
  confirmed: number;
  /** confirmed as a share of created, 0 to 100, one decimal. */
  conversionPercent: string;
  /** Rental charges of the confirmed bookings, deposits left out. */
  bookedValue: string;
  averageValue: string;
  byStatus: ({ status: BookingStatus } & CountAndValue)[];
  byChannel: ({ channel: BookingChannel } & CountAndValue)[];
  byDay: ({ date: string } & CountAndValue)[];
  byCategory: ({ id: string; name: string } & CountAndValue)[];
  byRentalType: ({ inventoryModel: InventoryModel } & CountAndValue)[];
  cancellations: {
    count: number;
    /** The reasons written down most often. */
    reasons: { reason: string; count: number }[];
  };
}

export interface OverdueRentalRow {
  rentalId: string;
  bookingId: string;
  reference: string;
  customerName: string;
  branchName: string;
  dueAt: string;
  hoursLate: number;
}

export interface RentalsReport {
  scope: ReportScope;
  handedOver: number;
  returned: number;
  returnedLate: number;
  /** Mean time out of the rentals returned in the period, in hours, one decimal. */
  averageHours: string;
  extensions: number;
  damageReports: number;
  /** Late fees charged in the period and not waived. */
  lateFees: CountAndValue;
  /** Out right now and past due, whatever the period. Longest overdue first. */
  overdueNow: OverdueRentalRow[];
}

export interface UtilizationRow {
  productId: string;
  productName: string;
  categoryName: string;
  inventoryModel: InventoryModel;
  /** Units that could be rented: working assets, active resources, rentable stock. */
  units: number;
  bookings: number;
  /** Hours booked inside the period by bookings that were kept, summed over units. */
  bookedHours: string;
  /** units × the hours in the period. */
  availableHours: string;
  /** bookedHours as a share of availableHours, 0 to 100, one decimal. */
  utilizationPercent: string;
  bookedValue: string;
}

export interface InventoryReport {
  scope: ReportScope;
  assets: { status: string; count: number }[];
  resources: { status: string; count: number }[];
  stock: { total: number; unavailable: number };
  utilization: UtilizationRow[];
}

export interface MaintenanceReport {
  scope: ReportScope;
  requests: { opened: number; resolved: number };
  workOrders: {
    created: number;
    completed: number;
    cancelled: number;
    /** Open right now. */
    open: number;
    /** Open and past the planned end. */
    overdue: number;
  };
  byType: { type: string; count: number }[];
  /** Costs recorded in the period. */
  cost: string;
  /** Hours units were out of service for work completed in the period, one decimal. */
  downtimeHours: string;
  topUnits: {
    kind: 'ASSET' | 'RESOURCE';
    id: string;
    label: string;
    productName: string;
    workOrders: number;
    cost: string;
    downtimeHours: string;
  }[];
}

export interface CustomersReport {
  scope: ReportScope;
  total: number;
  /** Customer records created in the period. */
  newCustomers: number;
  /** Customers with a booking created in the period. */
  active: number;
  /** Of those, the ones who had already booked before the period. */
  returning: number;
  /** returning as a share of active, 0 to 100, one decimal. */
  retentionPercent: string;
  top: ({ id: string; name: string } & CountAndValue)[];
}

export interface FinancialReport {
  scope: ReportScope;
  summary: FinanceSummary;
  /** Discounts given on bookings created in the period, from their stored price breakdowns. */
  discounts: CountAndValue;
  /** Late fees and damage recoveries recognised as income in the period. */
  penalties: { lateFees: string; damages: string; total: string };
  byBranch: { id: string; name: string; revenue: string; collections: string }[];
}

export interface AnalyticsReport {
  scope: ReportScope;
  /** The same figures for the period of equal length just before. */
  previous: { from: string; to: string; bookings: number; bookedValue: string };
  bookings: number;
  bookedValue: string;
  averageBookingValue: string;
  conversionPercent: string;
  retentionPercent: string;
  /** By booked value, highest first. */
  bestProducts: UtilizationRow[];
  /** By number of bookings, highest first. */
  mostRented: UtilizationRow[];
  /** Products with units to rent and the lowest use, lowest first. */
  underutilized: UtilizationRow[];
  /** When rentals start. Weekday 0 is Monday. */
  peakWeekdays: { weekday: number; bookings: number }[];
  peakHours: { hour: number; bookings: number }[];
  /** Bookings by the week they start in. */
  demandByWeek: ({ weekStart: string } & CountAndValue)[];
}

export const REPORT_EXPORTS = {
  bookings: 'Bookings',
  utilization: 'Utilization by product',
  customers: 'Top customers',
  maintenance: 'Maintenance by unit',
  collections: 'Collections by day',
  overdue: 'Overdue rentals',
} as const;
export type ReportExportKey = keyof typeof REPORT_EXPORTS;
export const REPORT_EXPORT_KEYS = Object.keys(REPORT_EXPORTS) as [
  ReportExportKey,
  ...ReportExportKey[],
];
/** Most rows one exported file holds. */
export const REPORT_EXPORT_MAX_ROWS = 10_000;
