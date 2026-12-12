'use client';

import { Alert } from '@rentflow/ui';
import { isClosedStatus } from '@/components/bookings/labels';
import { ErrorState } from '@/components/data-state';
import {
  MAX_PAGES,
  PAGE_SIZE,
  type BookingFilter,
  type useBookingWindow,
} from './use-booking-window';

/**
 * What the reader should know about the bookings behind a view: that they
 * could not be loaded, that there were too many to show, and how many are
 * shown or hidden.
 */
export function WindowNotes({
  query,
  shown,
  filter,
  span,
}: {
  query: ReturnType<typeof useBookingWindow>;
  shown: number;
  filter: BookingFilter;
  /** Completes "No bookings in …": "these weeks", "this week", "this day". */
  span: string;
}) {
  if (query.isError && !query.data) {
    return (
      <ErrorState
        subject="the bookings"
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  if (!query.data) return null;
  const all = query.data.items;
  const closedHidden = filter.closed
    ? 0
    : all.filter((booking) => isClosedStatus(booking.status)).length;
  const filtered = all.length - closedHidden - shown;
  const parts = [
    shown === 0
      ? `No bookings shown in ${span}.`
      : `${shown.toLocaleString()} booking${shown === 1 ? '' : 's'} in ${span}.`,
    filtered > 0 && `${filtered.toLocaleString()} hidden by the status filter.`,
    closedHidden > 0 &&
      `${closedHidden.toLocaleString()} cancelled, rejected, expired or no-show ${closedHidden === 1 ? 'one is' : 'ones are'} hidden.`,
  ].filter(Boolean);
  return (
    <>
      {!query.data.complete && (
        <Alert variant="warning" title="Not every booking is shown">
          This period has more than {(PAGE_SIZE * MAX_PAGES).toLocaleString()} bookings. Use a
          shorter view or the bookings list to see the rest.
        </Alert>
      )}
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {parts.join(' ')}
      </p>
    </>
  );
}
