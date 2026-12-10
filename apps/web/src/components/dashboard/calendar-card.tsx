'use client';

import { BOOKING_STATUS_LABELS, type BookingSummary } from '@rentflow/types';
import { Button, cn, RadioGroup } from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import {
  bookingBarClasses,
  BookingStatusBadge,
  formatPeriod,
  isClosedStatus,
} from '@/components/bookings/labels';
import {
  addDays,
  addMonths,
  dateKeyOf,
  formatLongDate,
  formatMonth,
  monthGrid,
  weekdayOf,
  zonedInstant,
} from '@/components/bookings/time';
import { DayActions, DayAddButton } from '@/components/bookings/day-actions';
import { ErrorState } from '@/components/data-state';
import { DAY_NAMES } from '@/components/pricing/labels';
import { api } from '@/lib/api';
import { useAuth, useTimezone } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';
import { CardLink, DashboardCard } from './dashboard-card';
import { formatRange } from './period';

const PAGE_SIZE = 100;
const MAX_PAGES = 3;

type View = 'month' | 'week' | 'day';
const VIEW_OPTIONS: readonly { value: View; label: string }[] = [
  { value: 'month', label: 'Month' },
  { value: 'week', label: 'Week' },
  { value: 'day', label: 'Day' },
];

/** What each view shows around a date, how it is named, and how far one step moves. */
const SHAPES: Record<
  View,
  {
    days: (anchor: string) => string[];
    label: (days: readonly string[], anchor: string) => string;
    step: (anchor: string, direction: 1 | -1) => string;
    /** Completes "Previous …" and "Next …". */
    unit: string;
    /** Chips drawn in a day before the rest are counted. */
    perDay: number;
  }
> = {
  month: {
    days: monthGrid,
    label: (_, anchor) => formatMonth(anchor),
    step: (anchor, direction) => addMonths(anchor, direction),
    unit: 'month',
    perDay: 2,
  },
  week: {
    days: (anchor) => {
      const monday = addDays(anchor, -weekdayOf(anchor));
      return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
    },
    label: (days) => formatRange({ from: days[0] ?? '', to: days[days.length - 1] ?? '' }),
    step: (anchor, direction) => addDays(anchor, 7 * direction),
    unit: 'week',
    perDay: 8,
  },
  day: {
    days: (anchor) => [anchor],
    label: (_, anchor) => formatLongDate(anchor),
    step: (anchor, direction) => addDays(anchor, direction),
    unit: 'day',
    perDay: Infinity,
  },
};

const timelineHref = (day: string) => `/app/calendar?view=timeline&date=${day}`;
const chipText = (booking: BookingSummary) => booking.itemSummary || booking.customer.displayName;

/** One booking as a small coloured chip that opens it. */
function Chip({ booking, timezone }: { booking: BookingSummary; timezone: string | undefined }) {
  return (
    <Link
      href={`/app/bookings/${booking.id}`}
      title={`${booking.reference} · ${booking.customer.displayName} · ${booking.itemSummary} · ${BOOKING_STATUS_LABELS[booking.status]} · ${formatPeriod(booking.startsAt, booking.endsAt, timezone)}`}
      className={cn(
        'block truncate rounded-md border px-1.5 py-0.5 text-[0.6875rem] font-medium leading-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        bookingBarClasses(booking.status),
      )}
    >
      {chipText(booking)}
      <span className="sr-only">
        , {booking.customer.displayName}, {booking.reference},{' '}
        {BOOKING_STATUS_LABELS[booking.status]}
      </span>
    </Link>
  );
}

/** A day's bookings in full: who, what, when and where it stands. */
function DayList({ day, bookings }: { day: string; bookings: readonly BookingSummary[] }) {
  if (bookings.length === 0) {
    return (
      <p className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
        Nothing is booked on {formatLongDate(day)}.
      </p>
    );
  }
  return (
    <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
      {bookings.map((booking) => (
        <li key={booking.id}>
          <Link
            href={`/app/bookings/${booking.id}`}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span className="flex min-w-0 flex-1 basis-48 flex-col">
              <span className="truncate text-sm font-medium">{chipText(booking)}</span>
              <span className="truncate text-xs text-muted-foreground">
                {booking.reference} · {booking.customer.displayName} ·{' '}
                {formatPeriod(booking.startsAt, booking.endsAt, booking.timezone)}
              </span>
            </span>
            <BookingStatusBadge status={booking.status} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * The bookings at every branch this person can see, by month, week or day.
 * Cancelled bookings and the like are left out.
 */
export function CalendarCard({ className }: { className?: string }) {
  const timezone = useTimezone();
  const { can } = useAuth();
  const [addOn, setAddOn] = useState<string | null>(null);
  const today = dateKeyOf(new Date(), timezone);
  const [view, setView] = useState<View>('month');
  const [anchor, setAnchor] = useState(today);
  const shape = SHAPES[view];
  const days = shape.days(anchor);
  const starts = [...days, addDays(days[days.length - 1] ?? anchor, 1)].map((day) =>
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
  const label = shape.label(days, anchor);
  const canAdd = can('bookings.manage');
  const weeks = days.length / 7;
  const span = view === 'day' ? 'on this day' : view === 'week' ? 'in this week' : 'in these weeks';

  return (
    <DashboardCard
      className={className}
      title="Booking Calendar"
      icon={<CalendarDays />}
      busy={bookings.isFetching}
      action={
        <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-2">
          <div className="flex items-center gap-0.5">
            <Button
              variant="outline"
              size="icon"
              className="size-7 rounded-full"
              aria-label={`Previous ${shape.unit}`}
              onClick={() => setAnchor(shape.step(anchor, -1))}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            <p
              className={cn(
                'px-1.5 text-center text-sm font-semibold',
                view === 'month' && 'min-w-28',
              )}
              aria-live="polite"
            >
              {label}
            </p>
            <Button
              variant="outline"
              size="icon"
              className="size-7 rounded-full"
              aria-label={`Next ${shape.unit}`}
              onClick={() => setAnchor(shape.step(anchor, 1))}
            >
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
          {!days.includes(today) && (
            <Button variant="outline" size="sm" className="h-7" onClick={() => setAnchor(today)}>
              Today
            </Button>
          )}
          <RadioGroup
            legend="Calendar view"
            layout="segmented"
            options={VIEW_OPTIONS}
            value={view}
            onChange={setView}
          />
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
        <div
          className={cn(
            'flex flex-1 flex-col gap-3 px-5 pb-5',
            bookings.isPlaceholderData && 'opacity-60',
          )}
        >
          {view === 'day' ? (
            <DayList day={anchor} bookings={byDay.get(anchor) ?? []} />
          ) : (
            <div className="flex flex-1 flex-col overflow-x-auto">
              <div
                role="grid"
                aria-label={label}
                aria-busy={bookings.isPending || bookings.isPlaceholderData}
                className="grid min-w-[26rem] flex-1 grid-cols-7 overflow-hidden rounded-xl border border-border"
                style={{ gridTemplateRows: `auto repeat(${weeks}, minmax(0, 1fr))` }}
              >
                <div role="row" className="contents">
                  {DAY_NAMES.map((name) => (
                    <div
                      key={name}
                      role="columnheader"
                      className="border-b border-border px-2 py-2 text-center text-xs font-semibold"
                    >
                      <span aria-hidden="true">{name.slice(0, 3)}</span>
                      <span className="sr-only">{name}</span>
                    </div>
                  ))}
                </div>
                {Array.from({ length: weeks }, (_, week) => (
                  <div key={week} role="row" className="contents">
                    {days.slice(week * 7, week * 7 + 7).map((day, column) => {
                      const list = byDay.get(day) ?? [];
                      const more = list.length - shape.perDay;
                      const outside = view === 'month' && day.slice(0, 7) !== anchor.slice(0, 7);
                      return (
                        <div
                          key={day}
                          role="gridcell"
                          className={cn(
                            'flex min-w-0 flex-col gap-0.5 border-border p-1',
                            view === 'month' ? 'min-h-[4.75rem]' : 'min-h-64',
                            column < 6 && 'border-r',
                            week < weeks - 1 && 'border-b',
                            outside && 'bg-muted/40',
                          )}
                        >
                          <Link
                            href={timelineHref(day)}
                            aria-label={`${formatLongDate(day)}: ${list.length.toLocaleString()} ${list.length === 1 ? 'booking' : 'bookings'}. Open the day timeline`}
                            aria-current={day === today ? 'date' : undefined}
                            className={cn(
                              'flex size-6 items-center justify-center self-start rounded-full text-xs font-semibold tabular-nums hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                              day === today
                                ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                                : outside && 'font-medium text-muted-foreground',
                            )}
                          >
                            {Number(day.slice(8))}
                          </Link>
                          {list.slice(0, shape.perDay).map((booking) => (
                            <Chip key={booking.id} booking={booking} timezone={timezone} />
                          ))}
                          {more > 0 && (
                            <Link
                              href={timelineHref(day)}
                              className="self-start rounded px-1 text-[0.6875rem] font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              +{more.toLocaleString()} more
                              <span className="sr-only"> on {formatLongDate(day)}</span>
                            </Link>
                          )}
                          {canAdd && day >= today && <DayAddButton day={day} onOpen={setAddOn} />}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <p aria-live="polite">
              {bookings.data &&
                (bookings.data.complete
                  ? `${live.length.toLocaleString()} ${live.length === 1 ? 'booking' : 'bookings'} ${span}, all branches, not counting cancelled ones`
                  : `Showing the first ${live.length.toLocaleString()} bookings ${span}`)}
            </p>
            <CardLink href="/app/calendar">Open calendar</CardLink>
          </div>
        </div>
      )}
      <DayActions day={addOn} today={today} timezone={timezone} onClose={() => setAddOn(null)} />
    </DashboardCard>
  );
}
