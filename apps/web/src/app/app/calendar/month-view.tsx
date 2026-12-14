'use client';

import { BOOKING_STATUS_LABELS, type BookingSummary } from '@rentflow/types';
import { cn, Skeleton } from '@rentflow/ui';
import Link from 'next/link';
import { bookingBarClasses, formatPeriod } from '@/components/bookings/labels';
import {
  CALENDAR_DAY_NAMES,
  dateKeyOf,
  formatLongDate,
  formatMonth,
  formatTime,
  monthGrid,
  zonedInstant,
  addDays,
} from '@/components/bookings/time';
import { DayAddButton } from '@/components/bookings/day-actions';
import type { ViewProps } from './calendar';
import { WindowNotes } from './window-notes';
import { passes, useBookingWindow } from './use-booking-window';

/** Each booking is a card of up to three lines, so two fit a day before "+n more". */
const SHOWN_PER_DAY = 2;

/** A month of bookings at one branch, each shown on every day it touches. */
export function MonthView({ state, timezone, go, filter, today, onAdd }: ViewProps) {
  const days = monthGrid(state.date);
  const bookings = useBookingWindow(state.branch, days[0]!, days[days.length - 1]!, timezone);
  const starts = [...days, addDays(days[days.length - 1]!, 1)].map((day) =>
    zonedInstant(day, 0, timezone).getTime(),
  );
  const shown = (bookings.data?.items ?? []).filter((booking) => passes(booking, filter));
  const byDay = new Map<string, BookingSummary[]>(days.map((day) => [day, []]));
  for (const booking of shown) {
    const from = Date.parse(booking.startsAt);
    const to = Date.parse(booking.endsAt);
    days.forEach((day, index) => {
      if (from < (starts[index + 1] ?? 0) && to > (starts[index] ?? 0))
        byDay.get(day)?.push(booking);
    });
  }
  const month = state.date.slice(0, 7);

  /** When the booking holds this day: its hours, when it starts or ends, or all day. */
  const whenOn = (booking: BookingSummary, day: string) => {
    const starts = dateKeyOf(new Date(booking.startsAt), timezone) === day;
    // A booking that ends at midnight does not touch the next day.
    const ends = dateKeyOf(new Date(Date.parse(booking.endsAt) - 1), timezone) === day;
    // "9 AM" rather than "9:00 AM", so a whole period fits a narrow day.
    const short = (iso: string) => formatTime(iso, timezone).replace(':00', '');
    const start = short(booking.startsAt);
    const end = short(booking.endsAt);
    if (starts && ends) return `${start} – ${end}`;
    if (starts) return `From ${start}`;
    if (ends) return `Until ${end}`;
    return 'All day';
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Scrolls sideways inside its own box on narrow screens. Relative, so the
          screen-reader text inside stays in the box instead of widening the page. */}
      <div className="relative overflow-x-auto">
        <div
          role="grid"
          aria-label={formatMonth(`${month}-01`)}
          aria-busy={bookings.isPending || bookings.isPlaceholderData}
          className={cn(
            'grid min-w-[46rem] grid-cols-7 overflow-hidden rounded-xl border border-border',
            bookings.isPlaceholderData && 'opacity-60',
          )}
        >
          <div role="row" className="contents">
            {CALENDAR_DAY_NAMES.map((name) => (
              <div
                key={name}
                role="columnheader"
                className="border-b border-border bg-muted/50 px-3 py-2 text-xs font-medium text-muted-foreground"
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
                const weekend = column === 0 || column === 6;
                return (
                  <div
                    key={day}
                    role="gridcell"
                    aria-current={day === today ? 'date' : undefined}
                    className={cn(
                      'flex min-h-32 min-w-0 flex-col gap-1 border-border p-2',
                      column < 6 && 'border-r',
                      week < 5 && 'border-b',
                      outside ? 'bg-muted/40' : weekend && 'bg-muted/15',
                      day === state.date && !outside && 'ring-2 ring-inset ring-primary/30',
                    )}
                  >
                    <button
                      type="button"
                      aria-label={`${formatLongDate(day)}: open the day`}
                      onClick={() => go({ view: 'day', date: day })}
                      className={cn(
                        'flex size-7 items-center justify-center self-start rounded-full text-sm font-medium tabular-nums hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        day === today && 'bg-primary text-primary-foreground hover:bg-primary/90',
                        day !== today && outside && 'text-muted-foreground',
                      )}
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
                            title={`${booking.reference} · ${booking.customer.displayName} · ${BOOKING_STATUS_LABELS[booking.status]} · ${formatPeriod(booking.startsAt, booking.endsAt, timezone)}${booking.itemSummary ? ` · ${booking.itemSummary}` : ''}`}
                            className={cn(
                              'flex min-w-0 flex-col gap-px rounded-md border border-l-[3px] px-1.5 py-1 text-xs leading-tight hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                              bookingBarClasses(booking.status),
                            )}
                          >
                            <span className="truncate text-[0.6875rem] tabular-nums opacity-80">
                              {whenOn(booking, day)}
                            </span>
                            <span className="truncate font-semibold">
                              {booking.customer.displayName}
                            </span>
                            <span className="truncate text-[0.6875rem] opacity-75">
                              {booking.itemSummary || booking.reference}
                            </span>
                            <span className="sr-only">
                              , {booking.reference}, {BOOKING_STATUS_LABELS[booking.status]}
                            </span>
                          </Link>
                        ))}
                        {more > 0 && (
                          <button
                            type="button"
                            onClick={() => go({ view: 'day', date: day })}
                            aria-label={`${more.toLocaleString()} more on ${formatLongDate(day)}: open the day`}
                            className="self-start rounded px-1 text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            +{more.toLocaleString()} more
                          </button>
                        )}
                      </>
                    )}
                    {onAdd && day >= today && <DayAddButton day={day} onOpen={onAdd} />}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <WindowNotes query={bookings} shown={shown.length} filter={filter} span="these weeks" />
    </div>
  );
}
