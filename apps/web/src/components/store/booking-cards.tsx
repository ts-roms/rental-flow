import type { PortalBookingSummary } from '@rentflow/types';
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
              className="flex flex-col gap-1.5 p-4 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:p-5"
            >
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{booking.reference}</span>
                <BookingStatusBadge status={booking.status} />
              </span>
              <span className="break-words text-sm">{booking.itemSummary || 'Booking'}</span>
              <span className="text-sm text-muted-foreground">
                {formatPeriod(booking.startsAt, booking.endsAt, booking.timezone)} ·{' '}
                {booking.branch.name}
              </span>
              <span className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="tabular-nums">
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
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
