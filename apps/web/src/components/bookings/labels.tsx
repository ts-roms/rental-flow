import {
  BOOKING_STATUS_LABELS,
  CUSTOMER_STATUS_LABELS,
  type BookingStatus,
  type CustomerStatus,
} from '@rentflow/types';
import { Badge, type BadgeProps } from '@rentflow/ui';
import { formatDateTime } from '@/lib/format';
import { dateKeyOf, formatTime, viewerTimezone } from './time';

type Variant = NonNullable<BadgeProps['variant']>;

/** The one place that decides how each booking status is coloured. */
const BOOKING_STATUS_VARIANTS: Record<BookingStatus, Variant> = {
  DRAFT: 'neutral',
  PENDING: 'warning',
  CONFIRMED: 'success',
  CHECKED_OUT: 'info',
  COMPLETED: 'neutral',
  CANCELLED: 'danger',
  REJECTED: 'danger',
  EXPIRED: 'neutral',
  NO_SHOW: 'danger',
};

/** The same colours as the badges, for bars and chips on the calendar and timeline. */
const BAR_CLASSES: Record<Variant, string> = {
  neutral: 'border-border bg-muted text-muted-foreground',
  success: 'border-success/40 bg-success/15 text-success',
  warning: 'border-warning/40 bg-warning/15 text-warning',
  danger: 'border-destructive/40 bg-destructive/10 text-destructive',
  info: 'border-primary/40 bg-primary/15 text-primary',
  accent: 'border-accent/40 bg-accent/10 text-accent',
};

/** Statuses of a booking that is over without having taken place. */
export const CLOSED_STATUSES: readonly BookingStatus[] = [
  'CANCELLED',
  'REJECTED',
  'EXPIRED',
  'NO_SHOW',
];

export function isClosedStatus(status: BookingStatus): boolean {
  return CLOSED_STATUSES.includes(status);
}

export function BookingStatusBadge({ status }: { status: BookingStatus }) {
  return <Badge variant={BOOKING_STATUS_VARIANTS[status]}>{BOOKING_STATUS_LABELS[status]}</Badge>;
}

/** Classes for a calendar chip or timeline bar of a booking in this status. */
export function bookingBarClasses(status: BookingStatus): string {
  const colours = BAR_CLASSES[BOOKING_STATUS_VARIANTS[status]];
  return isClosedStatus(status) ? `${colours} line-through opacity-60` : colours;
}

/** The legend entries for the calendar and timeline: one per colour in use. */
export const STATUS_LEGEND: readonly BookingStatus[] = ['PENDING', 'CONFIRMED', 'CHECKED_OUT'];

const CUSTOMER_STATUS_VARIANTS: Record<CustomerStatus, Variant> = {
  ACTIVE: 'success',
  BLOCKED: 'danger',
  ARCHIVED: 'neutral',
};

export function CustomerStatusBadge({ status }: { status: CustomerStatus }) {
  return <Badge variant={CUSTOMER_STATUS_VARIANTS[status]}>{CUSTOMER_STATUS_LABELS[status]}</Badge>;
}

/** A period in words. The date is said once when it starts and ends on the same day. */
export function formatPeriod(startsAt: string, endsAt: string, timeZone: string | undefined) {
  const sameDay = dateKeyOf(new Date(startsAt), timeZone) === dateKeyOf(new Date(endsAt), timeZone);
  return `${formatDateTime(startsAt, timeZone)} – ${
    sameDay ? formatTime(endsAt, timeZone) : formatDateTime(endsAt, timeZone)
  }`;
}

/** Says which time zone times are shown in, when it is not the viewer's own. */
export function TimezoneNote({
  timezone,
  className = '',
}: {
  timezone: string | undefined;
  className?: string;
}) {
  if (!timezone || timezone === viewerTimezone()) return null;
  return (
    <p className={`text-xs text-muted-foreground ${className}`}>
      Times are shown in {timezone} time, the time at the branch.
    </p>
  );
}
