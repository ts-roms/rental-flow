import {
  CUSTOMER_REQUEST_STATUS_LABELS,
  type CustomerRequestInfo,
  type CustomerRequestStatus,
  type CustomerRequestType,
} from '@rentflow/types';
import { Badge, type BadgeProps } from '@rentflow/ui';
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
