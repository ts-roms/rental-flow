'use client';

import type { BookingSummary } from '@rentflow/types';
import {
  Button,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { BookOpenCheck, ListChecks, Plus } from 'lucide-react';
import Link from 'next/link';
import { Avatar } from '@/components/avatar';
import { BookingStatusBadge, formatPeriod } from '@/components/bookings/labels';
import { dateKeyOf, formatTime } from '@/components/bookings/time';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { CardLink, DashboardCard } from './dashboard-card';

const SHOWN = 6;

function shortDate(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', timeZone }).format(
      new Date(iso),
    );
  } catch {
    return new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric' }).format(
      new Date(iso),
    );
  }
}

/** "Dec 4 – 7", or "Dec 4, 9:00 AM – 11:00 AM" for a booking within one day. */
function compactPeriod(booking: BookingSummary): string {
  const { startsAt, endsAt, timezone } = booking;
  const start = dateKeyOf(new Date(startsAt), timezone);
  const end = dateKeyOf(new Date(endsAt), timezone);
  if (start === end) {
    return `${shortDate(startsAt, timezone)}, ${formatTime(startsAt, timezone)} – ${formatTime(endsAt, timezone)}`;
  }
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  return `${shortDate(startsAt, timezone)} – ${sameMonth ? Number(end.slice(8)) : shortDate(endsAt, timezone)}`;
}

/** The newest bookings, whatever their dates. */
export function RecentBookingsCard({ className }: { className?: string }) {
  const { can } = useAuth();
  const query = { page: 1, pageSize: SHOWN };
  const bookings = useQuery({
    queryKey: queryKeys.bookings.list(query),
    queryFn: ({ signal }) => api.bookings.list(query, { signal }),
  });

  return (
    <DashboardCard
      className={className}
      title="Recent bookings"
      icon={<ListChecks />}
      description="The newest first"
      action={<CardLink href="/app/bookings">View all</CardLink>}
    >
      {bookings.isPending ? (
        <RowsSkeleton label="Loading recent bookings" rows={5} />
      ) : bookings.isError ? (
        <ErrorState
          subject="the recent bookings"
          error={bookings.error}
          onRetry={() => void bookings.refetch()}
          retrying={bookings.isFetching}
        />
      ) : bookings.data.items.length === 0 ? (
        <EmptyState
          icon={<BookOpenCheck />}
          title="No bookings yet"
          description="Bookings made by your team or by customers will show here."
          action={
            can('bookings.create') && (
              <Button asChild>
                <Link href="/app/bookings/new">
                  <Plus aria-hidden="true" />
                  New booking
                </Link>
              </Button>
            )
          }
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-5">Booking</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Items</TableHead>
              <TableHead>Period</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="pr-5 text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {bookings.data.items.map((booking) => (
              <TableRow key={booking.id}>
                <TableCell className="whitespace-nowrap pl-5 font-medium">
                  <TextLink href={`/app/bookings/${booking.id}`}>{booking.reference}</TextLink>
                </TableCell>
                <TableCell>
                  <span className="flex items-center gap-2.5">
                    <Avatar name={booking.customer.displayName} size="sm" />
                    <span className="max-w-40 truncate">{booking.customer.displayName}</span>
                  </span>
                </TableCell>
                <TableCell>
                  <span className="block max-w-48 truncate" title={booking.itemSummary}>
                    {booking.itemSummary || '—'}
                  </span>
                </TableCell>
                <TableCell
                  className="whitespace-nowrap text-muted-foreground"
                  title={formatPeriod(booking.startsAt, booking.endsAt, booking.timezone)}
                >
                  {compactPeriod(booking)}
                </TableCell>
                <TableCell>
                  <BookingStatusBadge status={booking.status} />
                </TableCell>
                <TableCell className="whitespace-nowrap pr-5 text-right font-medium tabular-nums">
                  {formatMoney(booking.totalAmount, booking.currency)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </DashboardCard>
  );
}
