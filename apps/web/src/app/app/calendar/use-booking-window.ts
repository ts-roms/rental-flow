'use client';

import type { BookingStatus, BookingSummary } from '@rentflow/types';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { isClosedStatus } from '@/components/bookings/labels';
import { addDays, zonedInstant } from '@/components/bookings/time';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';

export const PAGE_SIZE = 100;
/** Enough for 1,000 bookings in the days shown; beyond that the view says so. */
export const MAX_PAGES = 10;

/**
 * The colour groups people can hide on the calendar. Each is named by the
 * status the colour stands for; the statuses that share its colour go with it.
 */
export const STATUS_GROUPS = [
  { key: 'PENDING', label: 'Pending', statuses: ['PENDING'] },
  { key: 'CONFIRMED', label: 'Confirmed', statuses: ['CONFIRMED'] },
  { key: 'CHECKED_OUT', label: 'Out on rent', statuses: ['CHECKED_OUT'] },
  { key: 'COMPLETED', label: 'Completed and drafts', statuses: ['COMPLETED', 'DRAFT'] },
] as const satisfies readonly { key: BookingStatus; label: string; statuses: BookingStatus[] }[];

export type StatusGroup = (typeof STATUS_GROUPS)[number]['key'];

export interface BookingFilter {
  /** Colour groups hidden by the reader. */
  hidden: ReadonlySet<StatusGroup>;
  /** Whether cancelled, rejected, expired, and no-show bookings are shown. */
  closed: boolean;
}

function groupOf(status: BookingStatus): StatusGroup | null {
  return (
    STATUS_GROUPS.find((group) => (group.statuses as readonly string[]).includes(status))?.key ??
    null
  );
}

/** Whether the filter lets a booking through. */
export function passes(booking: BookingSummary, filter: BookingFilter): boolean {
  if (isClosedStatus(booking.status)) return filter.closed;
  const group = groupOf(booking.status);
  return group === null || !filter.hidden.has(group);
}

/**
 * Every booking at a branch that touches the days from `first` up to and
 * including `last`, in the branch's time zone. Fetched page by page.
 */
export function useBookingWindow(
  branchId: string,
  first: string,
  last: string,
  timezone: string | undefined,
) {
  const range = {
    branchId,
    from: zonedInstant(first, 0, timezone).toISOString(),
    to: zonedInstant(addDays(last, 1), 0, timezone).toISOString(),
  };
  return useQuery({
    queryKey: queryKeys.bookings.window(range),
    queryFn: async ({ signal }) => {
      const items: BookingSummary[] = [];
      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const result = await api.bookings.list({ ...range, page, pageSize: PAGE_SIZE }, { signal });
        items.push(...result.items);
        if (page >= result.pagination.totalPages) return { items, complete: true };
      }
      return { items, complete: false };
    },
    placeholderData: keepPreviousData,
  });
}
