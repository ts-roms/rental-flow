'use client';

import { BOOKING_STATUS_LABELS, type BookingStatus, type BookingSummary } from '@rentflow/types';
import { Alert, Button, Checkbox, Dialog, Skeleton } from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useId, useState } from 'react';
import {
  BookingStatusBadge,
  STATUS_LEGEND,
  TimezoneNote,
  bookingBarClasses,
  formatPeriod,
  isClosedStatus,
} from '@/components/bookings/labels';
import {
  addDays,
  addMonths,
  dateKeyOf,
  formatLongDate,
  formatMonth,
  formatTime,
  CALENDAR_DAY_NAMES,
  monthGrid,
  zonedInstant,
} from '@/components/bookings/time';
import { DayActions, DayAddButton } from '@/components/bookings/day-actions';
import { ErrorState } from '@/components/data-state';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';
import type { CalendarState } from './calendar';

const PAGE_SIZE = 100;
/** Enough for 1,000 bookings in the six weeks shown; beyond that the grid says so. */
const MAX_PAGES = 10;
const SHOWN_PER_DAY = 3;

interface ViewProps {
  state: CalendarState;
  timezone: string | undefined;
  go: (patch: Partial<CalendarState>) => void;
}

/** The colour key, which also filters: picking a status shows only its bookings. */
function StatusFilter({
  only,
  onPick,
}: {
  only: BookingStatus | null;
  onPick: (status: BookingStatus | null) => void;
}) {
  return (
    <ul aria-label="Show only one status" className="flex flex-wrap items-center gap-1 text-xs">
      {STATUS_LEGEND.map((status) => (
        <li key={status}>
          <button
            type="button"
            aria-pressed={only === status}
            onClick={() => onPick(only === status ? null : status)}
            className={`flex items-center gap-1.5 rounded-md border px-2 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              only === status
                ? 'border-border bg-muted font-semibold text-foreground'
                : 'border-transparent text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            <span
              aria-hidden="true"
              className={`size-3 rounded-sm border ${bookingBarClasses(status)}`}
            />
            {BOOKING_STATUS_LABELS[status]}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** A month of bookings at one branch, each shown on every day it touches. */
export function MonthView({ state, timezone, go }: ViewProps) {
  const closedId = useId();
  const { can } = useAuth();
  const canAdd = can('bookings.manage');
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [addOn, setAddOn] = useState<string | null>(null);
  /** A status picked in the colour key: only its bookings are shown. */
  const [only, setOnly] = useState<BookingStatus | null>(null);
  const days = monthGrid(state.date);
  const starts = [...days, addDays(days[days.length - 1] ?? state.date, 1)].map((day) =>
    zonedInstant(day, 0, timezone).getTime(),
  );
  const range = {
    branchId: state.branch,
    from: new Date(starts[0] ?? 0).toISOString(),
    to: new Date(starts[starts.length - 1] ?? 0).toISOString(),
  };
  const bookings = useQuery({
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

  const open = (bookings.data?.items ?? []).filter(
    (booking) => state.closed || !isClosedStatus(booking.status),
  );
  const shown = only ? open.filter((booking) => booking.status === only) : open;
  const byDay = new Map<string, BookingSummary[]>(days.map((day) => [day, []]));
  for (const booking of shown) {
    const from = Date.parse(booking.startsAt);
    const to = Date.parse(booking.endsAt);
    days.forEach((day, index) => {
      if (from < (starts[index + 1] ?? 0) && to > (starts[index] ?? 0))
        byDay.get(day)?.push(booking);
    });
  }
  const today = dateKeyOf(new Date(), timezone);
  const month = state.date.slice(0, 7);
  const hidden = (bookings.data?.items.length ?? 0) - open.length;
  const dayList = openDay ? (byDay.get(openDay) ?? []) : [];

  /** The time a booking starts on this day, or a mark that it began earlier. */
  const chipTime = (booking: BookingSummary, day: string) =>
    dateKeyOf(new Date(booking.startsAt), timezone) === day
      ? formatTime(booking.startsAt, timezone)
      : 'cont.';

  return (
    <div className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            aria-label="Previous month"
            onClick={() => go({ date: addMonths(state.date, -1) })}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            aria-label="Next month"
            onClick={() => go({ date: addMonths(state.date, 1) })}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
          <Button variant="outline" onClick={() => go({ date: today })}>
            Today
          </Button>
          <h2 className="ml-1 text-base font-semibold" aria-live="polite">
            {formatMonth(`${month}-01`)}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <StatusFilter only={only} onPick={setOnly} />
          <div className="flex items-center gap-2">
            <Checkbox
              id={closedId}
              checked={state.closed}
              onChange={(event) => go({ closed: event.target.checked })}
            />
            <label htmlFor={closedId} className="text-sm">
              Show cancelled
            </label>
          </div>
        </div>
      </div>

      {bookings.isError && !bookings.data ? (
        <ErrorState
          subject="the bookings"
          error={bookings.error}
          onRetry={() => void bookings.refetch()}
          retrying={bookings.isFetching}
        />
      ) : (
        <>
          {bookings.data && !bookings.data.complete && (
            <Alert variant="warning" title="Not every booking is shown">
              This period has more than {(PAGE_SIZE * MAX_PAGES).toLocaleString()} bookings. Use the
              day timeline or the bookings list to see the rest.
            </Alert>
          )}
          {/* Scrolls sideways inside its own box on narrow screens. */}
          <div className="relative overflow-x-auto">
            <div
              role="grid"
              aria-label={formatMonth(`${month}-01`)}
              aria-busy={bookings.isPending || bookings.isPlaceholderData}
              className={`grid min-w-[44rem] grid-cols-7 overflow-hidden rounded-md border border-border ${
                bookings.isPlaceholderData ? 'opacity-60' : ''
              }`}
            >
              <div role="row" className="contents">
                {CALENDAR_DAY_NAMES.map((name) => (
                  <div
                    key={name}
                    role="columnheader"
                    className="border-b border-border bg-muted px-2 py-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground"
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
                    const outside = day.slice(0, 7) !== month;
                    return (
                      <div
                        key={day}
                        role="gridcell"
                        className={`flex min-h-28 min-w-0 flex-col gap-1 border-border p-1.5 ${
                          column < 6 ? 'border-r' : ''
                        } ${week < 5 ? 'border-b' : ''} ${outside ? 'bg-muted/40' : ''}`}
                      >
                        <button
                          type="button"
                          aria-label={`${formatLongDate(day)}: open the day timeline`}
                          onClick={() => go({ view: 'timeline', date: day })}
                          className={`self-start rounded-full px-1.5 text-xs font-medium tabular-nums hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            day === today
                              ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                              : outside
                                ? 'text-muted-foreground'
                                : ''
                          }`}
                        >
                          {Number(day.slice(8))}
                        </button>
                        {bookings.isPending ? (
                          week === 0 && <Skeleton className="h-5 w-full" />
                        ) : (
                          <>
                            {list.slice(0, SHOWN_PER_DAY).map((booking) => (
                              <Link
                                key={booking.id}
                                href={`/app/bookings/${booking.id}`}
                                title={`${booking.reference} · ${booking.customer.displayName} · ${BOOKING_STATUS_LABELS[booking.status]} · ${formatPeriod(booking.startsAt, booking.endsAt, timezone)}`}
                                className={`block truncate rounded border px-1.5 py-0.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${bookingBarClasses(booking.status)}`}
                              >
                                <span className="tabular-nums">{chipTime(booking, day)}</span>{' '}
                                {booking.customer.displayName}
                                <span className="sr-only">
                                  , {booking.reference}, {BOOKING_STATUS_LABELS[booking.status]}
                                </span>
                              </Link>
                            ))}
                            {more > 0 && (
                              <button
                                type="button"
                                onClick={() => setOpenDay(day)}
                                aria-label={`${more.toLocaleString()} more on ${formatLongDate(day)}`}
                                className="self-start rounded px-1 text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                +{more.toLocaleString()} more
                              </button>
                            )}
                          </>
                        )}
                        {canAdd && day >= today && <DayAddButton day={day} onOpen={setAddOn} />}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {bookings.data &&
                (shown.length === 0
                  ? `No ${only ? `${BOOKING_STATUS_LABELS[only].toLowerCase()} ` : ''}bookings in these weeks.`
                  : `${shown.length.toLocaleString()} ${only ? `${BOOKING_STATUS_LABELS[only].toLowerCase()} ` : ''}booking${shown.length === 1 ? '' : 's'} in these weeks.`)}
              {hidden > 0 &&
                ` ${hidden.toLocaleString()} cancelled, rejected, expired, or no-show ${hidden === 1 ? 'one is' : 'ones are'} hidden.`}
            </p>
          </div>
          <TimezoneNote timezone={timezone} />
        </>
      )}

      <Dialog
        open={openDay !== null}
        onClose={() => setOpenDay(null)}
        size="lg"
        title={openDay ? formatLongDate(openDay) : ''}
        description={`${dayList.length.toLocaleString()} booking${dayList.length === 1 ? '' : 's'}`}
      >
        <ul className="flex flex-col divide-y divide-border">
          {dayList.map((booking) => (
            <li key={booking.id} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <TextLink href={`/app/bookings/${booking.id}`}>{booking.reference}</TextLink>
                  <span>{booking.customer.displayName}</span>
                </span>
                <BookingStatusBadge status={booking.status} />
              </div>
              <p className="text-xs text-muted-foreground">
                {formatPeriod(booking.startsAt, booking.endsAt, timezone)}
                {booking.itemSummary && ` · ${booking.itemSummary}`}
              </p>
            </li>
          ))}
        </ul>
      </Dialog>
      <DayActions
        day={addOn}
        today={today}
        timezone={timezone}
        branchId={state.branch}
        onClose={() => setAddOn(null)}
      />
    </div>
  );
}
