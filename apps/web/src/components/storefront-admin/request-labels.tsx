import {
  CUSTOMER_REQUEST_STATUS_LABELS,
  type CustomerRequestInfo,
  type CustomerRequestStatus,
  type CustomerRequestType,
} from '@rentflow/types';
import { Badge, type BadgeProps } from '@rentflow/ui';
import {
  CalendarClock,
  CalendarPlus,
  CalendarX2,
  MessageCircleQuestion,
  type LucideIcon,
} from 'lucide-react';
import { formatPeriod } from '@/components/bookings/labels';
import { formatDateTime } from '@/lib/format';
import { withQuery } from '@/lib/url-state';

export const REQUEST_STATUSES: readonly CustomerRequestStatus[] = [
  'OPEN',
  'RESOLVED',
  'DECLINED',
  'WITHDRAWN',
];

export const REQUEST_TYPES: readonly CustomerRequestType[] = [
  'CANCELLATION',
  'RESCHEDULE',
  'EXTENSION',
  'SUPPORT',
];

/** The picture for each kind of request, the same in the inbox and on the booking. */
export const REQUEST_TYPE_ICONS: Record<CustomerRequestType, LucideIcon> = {
  CANCELLATION: CalendarX2,
  RESCHEDULE: CalendarClock,
  EXTENSION: CalendarPlus,
  SUPPORT: MessageCircleQuestion,
};

/** The colours of each kind's icon tile. */
export const REQUEST_TYPE_TONES: Record<CustomerRequestType, string> = {
  CANCELLATION: 'bg-destructive/10 text-destructive',
  RESCHEDULE: 'bg-primary/10 text-primary',
  EXTENSION: 'bg-success/15 text-success',
  SUPPORT: 'bg-warning/15 text-warning',
};

/** How long a request has waited, in words: "3 hours", "2 days". */
export function waitedFor(createdAt: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(createdAt)) / 60_000));
  const unit = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
  if (minutes < 60) return minutes < 1 ? 'under a minute' : unit(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return unit(hours, 'hour');
  return unit(Math.floor(hours / 24), 'day');
}

const STATUS_VARIANTS: Record<CustomerRequestStatus, NonNullable<BadgeProps['variant']>> = {
  OPEN: 'warning',
  RESOLVED: 'success',
  DECLINED: 'danger',
  WITHDRAWN: 'neutral',
};

export function RequestStatusBadge({ status }: { status: CustomerRequestStatus }) {
  return <Badge variant={STATUS_VARIANTS[status]}>{CUSTOMER_REQUEST_STATUS_LABELS[status]}</Badge>;
}

/** The new times a customer asked for, in the booking's own time zone. Null when none were given. */
export function requestedTimes(
  request: Pick<CustomerRequestInfo, 'requestedStartsAt' | 'requestedEndsAt' | 'timezone'>,
): string | null {
  const { requestedStartsAt: start, requestedEndsAt: end, timezone } = request;
  if (start && end) return formatPeriod(start, end, timezone);
  if (end) return `Until ${formatDateTime(end, timezone)}`;
  if (start) return `From ${formatDateTime(start, timezone)}`;
  return null;
}

/** The inbox showing every request about one booking, with one of them opened. */
export function requestInboxHref(bookingId: string, requestId?: string): string {
  return withQuery('/app/requests', { status: 'all', booking: bookingId, open: requestId });
}
