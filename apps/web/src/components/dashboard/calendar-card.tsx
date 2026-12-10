'use client';

import { BOOKING_STATUS_LABELS, type BookingSummary } from '@rentflow/types';
import { Button, cn } from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { bookingBarClasses, formatPeriod, isClosedStatus } from '@/components/bookings/labels';
import {
  addDays,
  addMonths,
  dateKeyOf,
  formatLongDate,
  formatMonth,
  monthGrid,
  zonedInstant,
} from '@/components/bookings/time';
import { ErrorState } from '@/components/data-state';
import { DAY_NAMES } from '@/components/pricing/labels';
import { api } from '@/lib/api';
import { useTimezone } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';
import { CardLink, DashboardCard } from './dashboard-card';

const PAGE_SIZE = 100;
const MAX_PAGES = 3;
const SHOWN_PER_DAY = 2;

/** A month of bookings at every branch this person can see, as small chips on each day. */
export function CalendarCard({ className }: { className?: string }) {
  const timezone = useTimezone();
  const today = dateKeyOf(new Date(), timezone);
  const [month, setMonth] = useState(`${today.slice(0, 7)}-01`);
  const days = monthGrid(month);
  const starts = [...days, addDays(days[days.length - 1] ?? month, 1)].map((day) =>
    zonedInstant(day, 0, timezone).getTime(),
  );
  const range = {
    branchId: 'all',
    from: new Date(starts[0] ?? 0).toISOString(),
    to: new Date(starts[starts.length - 1] ?? 0).toISOString(),
  };
  const bookings = useQuery({
    queryKey: queryKeys.bookings.window(range),
    queryFn: async ({ signal }) => {
      const items: BookingSummary[] = [];
      const span = { from: range.from, to: range.to };
      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const result = await api.bookings.list({ ...span, page, pageSize: PAGE_SIZE }, { signal });
        items.push(...result.items);
        if (page >= result.pagination.totalPages) return { items, complete: true };
      }
      return { items, complete: false };
    },
    placeholderData: keepPreviousData,
  });

  const live = (bookings.data?.items ?? []).filter((booking) => !isClosedStatus(booking.status));
  const byDay = new Map<string, BookingSummary[]>(days.map((day) => [day, []]));
  for (const booking of live) {
    const from = Date.parse(booking.startsAt);
    const to = Date.parse(booking.endsAt);
    days.forEach((day, index) => {
      if (from < (starts[index + 1] ?? 0) && to > (starts[index] ?? 0))
        byDay.get(day)?.push(booking);
    });
  }
  const current = month.slice(0, 7);
  const label = formatMonth(month);

  return (
    <DashboardCard
      className={className}
      title="Booking calendar"
      icon={<CalendarDays />}
      description="All branches, in the business's time zone"
      busy={bookings.isFetching}
      action={
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label="Previous month"
            onClick={() => setMonth(addMonths(month, -1))}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <p className="min-w-32 text-center text-sm font-semibold" aria-live="polite">
            {label}
          </p>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label="Next month"
            onClick={() => setMonth(addMonths(month, 1))}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
          {current !== today.slice(0, 7) && (
            <Button
              variant="outline"
              size="sm"
              className="ml-1"
              onClick={() => setMonth(`${today.slice(0, 7)}-01`)}
            >
              Today
            </Button>
          )}
        </div>
      }
    >
      {bookings.isError && !bookings.data ? (
        <ErrorState
          subject="the calendar"
          error={bookings.error}
          onRetry={() => void bookings.refetch()}
          retrying={bookings.isFetching}
        />
      ) : (
        <div className="flex flex-col gap-3 px-5 pb-5">
          <div className="overflow-x-auto">
            <div
              role="grid"
              aria-label={label}
              aria-busy={bookings.isPending || bookings.isPlaceholderData}
              className={cn(
                'grid min-w-[36rem] grid-cols-7 overflow-hidden rounded-lg border border-border',
                bookings.isPlaceholderData && 'opacity-60',
              )}
            >
              <div role="row" className="contents">
                {DAY_NAMES.map((name) => (
                  <div
                    key={name}
                    role="columnheader"
                    className="border-b border-border bg-muted/60 px-2 py-1.5 text-center text-xs font-semibold text-muted-foreground"
                  >
                    <span aria-hidden="true">{name.slice(0, 3)}</span>
                    <span className="sr-only">{name}</span>
                  </div>
                ))}
              </div>
              {Array.from({ length: 6 }, (_, week) => (
                <div key={week} role="row" className="contents">
                  {days.slice(week * 7, week * 7 + 7).map((day, column) => {
                    const list = byDay.get(day) ?? [];
                    const more = list.length - SHOWN_PER_DAY;
                    const outside = day.slice(0, 7) !== current;
                    return (
                      <div
                        key={day}
                        role="gridcell"
                        className={cn(
                          'flex min-h-20 min-w-0 flex-col gap-0.5 border-border p-1',
                          column < 6 && 'border-r',
                          week < 5 && 'border-b',
                          outside && 'bg-muted/40',
                        )}
                      >
                        <Link
                          href={`/app/calendar?view=timeline&date=${day}`}
                          aria-label={`${formatLongDate(day)}: ${list.length.toLocaleString()} ${list.length === 1 ? 'booking' : 'bookings'}. Open the day timeline`}
                          className={cn(
                            'flex size-6 items-center justify-center self-start rounded-full text-xs font-medium tabular-nums hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            day === today
                              ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                              : outside && 'text-muted-foreground',
                          )}
                        >
                          {Number(day.slice(8))}
                        </Link>
                        {list.slice(0, SHOWN_PER_DAY).map((booking) => (
                          <Link
                            key={booking.id}
                            href={`/app/bookings/${booking.id}`}
                            title={`${booking.reference} · ${booking.customer.displayName} · ${BOOKING_STATUS_LABELS[booking.status]} · ${formatPeriod(booking.startsAt, booking.endsAt, timezone)}`}
                            className={cn(
                              'block truncate rounded border px-1 py-px text-[0.6875rem] font-medium leading-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                              bookingBarClasses(booking.status),
                            )}
                          >
                            {booking.customer.displayName}
                            <span className="sr-only">
                              , {booking.reference}, {BOOKING_STATUS_LABELS[booking.status]}
                            </span>
                          </Link>
                        ))}
                        {more > 0 && (
                          <Link
                            href={`/app/calendar?view=timeline&date=${day}`}
                            className="self-start rounded px-1 text-[0.6875rem] font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            +{more.toLocaleString()} more
                            <span className="sr-only"> on {formatLongDate(day)}</span>
                          </Link>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <p aria-live="polite">
              {bookings.data &&
                (bookings.data.complete
                  ? `${live.length.toLocaleString()} ${live.length === 1 ? 'booking' : 'bookings'} in these weeks, not counting cancelled ones`
                  : `Showing the first ${live.length.toLocaleString()} bookings in these weeks`)}
            </p>
            <CardLink href="/app/calendar">Open calendar</CardLink>
          </div>
        </div>
      )}
    </DashboardCard>
  );
}
