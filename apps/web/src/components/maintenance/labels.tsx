import type {
  MaintenanceCostType,
  MaintenancePriority,
  MaintenanceRequestStatus,
  MaintenanceSource,
  MaintenanceUnit,
  WorkOrderOutcome,
  WorkOrderStatus,
  WorkOrderType,
} from '@rentflow/types';
import { Badge, type BadgeProps } from '@rentflow/ui';
import { ClipboardCheck, ShieldCheck, Sparkles, Wrench, type LucideIcon } from 'lucide-react';
import { dateKeyOf, formatTime } from '@/components/bookings/time';
import { formatLateness } from '@/components/rentals/time';
import { formatDateTime } from '@/lib/format';

type Variant = NonNullable<BadgeProps['variant']>;

export const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export const PRIORITY_LABELS: Record<MaintenancePriority, string> = {
  LOW: 'Low',
  NORMAL: 'Normal',
  HIGH: 'High',
  URGENT: 'Urgent',
};
const PRIORITY_VARIANTS: Record<MaintenancePriority, Variant> = {
  LOW: 'neutral',
  NORMAL: 'neutral',
  HIGH: 'warning',
  URGENT: 'danger',
};

export const WORK_ORDER_TYPES = ['REPAIR', 'PREVENTIVE', 'INSPECTION', 'CLEANING'] as const;
export const WORK_ORDER_TYPE_LABELS: Record<WorkOrderType, string> = {
  REPAIR: 'Repair',
  PREVENTIVE: 'Preventive',
  INSPECTION: 'Inspection',
  CLEANING: 'Cleaning',
};

/** The icon each kind of work wears in lists. */
export const WORK_ORDER_TYPE_ICONS: Record<WorkOrderType, LucideIcon> = {
  REPAIR: Wrench,
  PREVENTIVE: ShieldCheck,
  INSPECTION: ClipboardCheck,
  CLEANING: Sparkles,
};

/** The tile colour for a priority: urgent and high stand out, the rest stay calm. */
export const PRIORITY_TILE_TONES: Record<MaintenancePriority, string> = {
  LOW: 'bg-muted text-muted-foreground',
  NORMAL: 'bg-primary/10 text-primary',
  HIGH: 'bg-warning/15 text-warning',
  URGENT: 'bg-destructive/10 text-destructive',
};

export const WORK_ORDER_STATUSES = ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;
export const WORK_ORDER_STATUS_LABELS: Record<WorkOrderStatus, string> = {
  SCHEDULED: 'Scheduled',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};
const WORK_ORDER_STATUS_VARIANTS: Record<WorkOrderStatus, Variant> = {
  SCHEDULED: 'info',
  IN_PROGRESS: 'warning',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
};

export const REQUEST_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'REJECTED'] as const;
export const REQUEST_STATUS_LABELS: Record<MaintenanceRequestStatus, string> = {
  OPEN: 'Open',
  IN_PROGRESS: 'Work planned',
  RESOLVED: 'Resolved',
  REJECTED: 'Rejected',
};
const REQUEST_STATUS_VARIANTS: Record<MaintenanceRequestStatus, Variant> = {
  OPEN: 'warning',
  IN_PROGRESS: 'info',
  RESOLVED: 'success',
  REJECTED: 'neutral',
};

export const SOURCE_LABELS: Record<MaintenanceSource, string> = {
  MANUAL: 'Reported by staff',
  DAMAGE_REPORT: 'Damage report',
  SCHEDULE: 'Schedule',
};

export const OUTCOME_LABELS: Record<WorkOrderOutcome, string> = {
  RETURNED_TO_SERVICE: 'Back in service',
  STILL_OUT_OF_SERVICE: 'Still out of service',
  RETIRED: 'Retired',
};

export const COST_TYPES = ['LABOR', 'PARTS', 'EXTERNAL', 'OTHER'] as const;
export const COST_TYPE_LABELS: Record<MaintenanceCostType, string> = {
  LABOR: 'Labour',
  PARTS: 'Parts',
  EXTERNAL: 'Outside service',
  OTHER: 'Other',
};

export function PriorityBadge({ priority }: { priority: MaintenancePriority }) {
  return <Badge variant={PRIORITY_VARIANTS[priority]}>{PRIORITY_LABELS[priority]} priority</Badge>;
}

export function WorkOrderStatusBadge({ status }: { status: WorkOrderStatus }) {
  return (
    <Badge variant={WORK_ORDER_STATUS_VARIANTS[status]}>{WORK_ORDER_STATUS_LABELS[status]}</Badge>
  );
}

export function RequestStatusBadge({ status }: { status: MaintenanceRequestStatus }) {
  return <Badge variant={REQUEST_STATUS_VARIANTS[status]}>{REQUEST_STATUS_LABELS[status]}</Badge>;
}

/** The page of the asset or resource a piece of maintenance is about. */
export function unitHref(unit: Pick<MaintenanceUnit, 'kind' | 'id'>): string {
  return unit.kind === 'ASSET' ? `/app/assets/${unit.id}` : `/app/resources/${unit.id}`;
}

/** How long a unit was out of service, in words: "45 minutes", "2 days 4 hours". */
export function formatDowntime(minutes: number): string {
  return formatLateness(Math.max(0, Math.round(minutes)));
}

/** A length of work in words, for schedules: "2 hours", "1 day". */
export const formatDuration = formatDowntime;

/** A planned window in the branch's time: "Dec 10, 2026, 9:00 AM – 11:00 AM", or both dates when it spans days. */
export function formatWindow(start: string, end: string, timeZone: string | undefined): string {
  const sameDay = dateKeyOf(new Date(start), timeZone) === dateKeyOf(new Date(end), timeZone);
  return `${formatDateTime(start, timeZone)} – ${
    sameDay ? formatTime(end, timeZone) : formatDateTime(end, timeZone)
  }`;
}
