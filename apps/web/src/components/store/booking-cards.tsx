import type { PortalBookingSummary } from '@rentflow/types';
import { CalendarDays, ChevronRight, MapPin } from 'lucide-react';
import Link from 'next/link';
import { BookingStatusBadge, formatPeriod } from '@/components/bookings/labels';
import { formatDateTime, formatMoney } from '@/lib/format';

/** Bookings as a list of cards that read well on a phone. Each opens the booking. */
export function BookingCards({
  bookings,
  hrefOf,
  stale = false,
}: {
  bookings: readonly PortalBookingSummary[];
  hrefOf: (booking: PortalBookingSummary) => string;
  /** A newer page is loading behind this one. */
  stale?: boolean;
}) {
  return (
    <ul
      aria-busy={stale}
      className={`flex flex-col divide-y divide-border ${stale ? 'opacity-60' : ''}`}
    >
      {bookings.map((booking) => {
        const owed = Number(booking.outstanding) > 0;
        return (
          <li key={booking.id}>
            <Link
              href={hrefOf(booking)}
              className="group flex items-center gap-3 p-4 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:p-5"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-2">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground tabular-nums">
                    {booking.reference}
                  </span>
                  <BookingStatusBadge status={booking.status} />
                </span>
                <span className="break-words font-semibold leading-snug">
                  {booking.itemSummary || 'Booking'}
                </span>
                <span className="flex flex-col gap-1 text-sm text-muted-foreground">
                  <span className="flex items-start gap-2">
                    <CalendarDays aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <span>{formatPeriod(booking.startsAt, booking.endsAt, booking.timezone)}</span>
                  </span>
                  <span className="flex items-start gap-2">
                    <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <span>{booking.branch.name}</span>
                  </span>
                </span>
                <span className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="font-semibold tabular-nums">
                    {formatMoney(booking.totalAmount, booking.currency)}
                  </span>
                  {owed && (
                    <span className="font-medium tabular-nums text-warning">
                      {formatMoney(booking.outstanding, booking.currency)} to pay
                    </span>
                  )}
                </span>
                {booking.status === 'PENDING' && booking.holdExpiresAt && (
                  <span className="text-xs text-muted-foreground">
                    Waiting for confirmation. Held until{' '}
                    {formatDateTime(booking.holdExpiresAt, booking.timezone)}.
                  </span>
                )}
              </span>
              <ChevronRight
                aria-hidden="true"
                className="hidden size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 sm:block"
              />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
