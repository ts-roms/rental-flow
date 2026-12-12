'use client';

import { BOOKING_STATUS_LABELS, type BookingSummary } from '@rentflow/types';
import { cn, Skeleton } from '@rentflow/ui';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { bookingBarClasses, formatPeriod } from '@/components/bookings/labels';
import {
  addDays,
  dateKeyOf,
  formatLongDate,
  formatTime,
  minutesOfDay,
  weekStart,
  zonedInstant,
} from '@/components/bookings/time';
import type { ViewProps } from './calendar';
import { passes, useBookingWindow } from './use-booking-window';
import { WindowNotes } from './window-notes';

const HOUR_PX = 52;
/** The height of one lane of multi-day bars, in rem: three lines of text. */
const BAR_REM = 3;
const DAY_PX = HOUR_PX * 24;
/** The shortest a booking is drawn, so a fifteen-minute one can still be read and clicked. */
const MIN_PX = 22;
/** Where the grid opens when nothing is booked earlier. */
const OPEN_AT_HOUR = 7;

function dayHeading(day: string) {
  const date = new Date(`${day}T00:00:00Z`);
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-PH', { ...options, timeZone: 'UTC' }).format(date);
  return { weekday: format({ weekday: 'short' }), day: Number(day.slice(8)) };
}

function hourLabel(hour: number) {
  return new Intl.DateTimeFormat('en-PH', { hour: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2000, 0, 1, hour)),
  );
}

interface Timed {
  booking: BookingSummary;
  top: number;
  height: number;
  lane: number;
  lanes: number;
}

interface Spanning {
  booking: BookingSummary;
  /** First and last column it covers, within the days shown. */
  from: number;
  to: number;
  lane: number;
  /** Whether it starts before the first day shown or ends after the last. */
  before: boolean;
  after: boolean;
}

/**
 * Splits bookings into those that fit inside one day, placed on the hour
 * grid side by side where they overlap, and those that run over more than
 * one day, placed as bars across the top.
 */
function layout(
  bookings: readonly BookingSummary[],
  days: readonly string[],
  timezone: string | undefined,
) {
  const timed = new Map<string, Timed[]>(days.map((day) => [day, []]));
  const spanning: Spanning[] = [];
  const spanLanes: number[] = [];
  const index = new Map(days.map((day, column) => [day, column]));
  const sorted = [...bookings].sort(
    (a, b) =>
      Date.parse(a.startsAt) - Date.parse(b.startsAt) ||
      Date.parse(b.endsAt) - Date.parse(a.endsAt),
  );

  for (const booking of sorted) {
    const start = new Date(booking.startsAt);
    const end = new Date(booking.endsAt);
    const firstDay = dateKeyOf(start, timezone);
    // A booking that ends at midnight does not touch the next day.
    const lastDay = dateKeyOf(new Date(end.getTime() - 1), timezone);
    if (firstDay === lastDay) {
      const top = (minutesOfDay(start, timezone) / 60) * HOUR_PX;
      const bottom =
        end.getTime() >= zonedInstant(addDays(firstDay, 1), 0, timezone).getTime()
          ? DAY_PX
          : (minutesOfDay(end, timezone) / 60) * HOUR_PX;
      timed
        .get(firstDay)
        ?.push({ booking, top, height: Math.max(bottom - top, MIN_PX), lane: 0, lanes: 1 });
      continue;
    }
    const from = index.get(firstDay) ?? (firstDay < days[0]! ? 0 : -1);
    const to = index.get(lastDay) ?? (lastDay > days[days.length - 1]! ? days.length - 1 : -1);
    if (from === -1 || to === -1) continue;
    let lane = spanLanes.findIndex((busyTo) => busyTo < from);
    if (lane === -1) lane = spanLanes.length;
    spanLanes[lane] = to;
    spanning.push({
      booking,
      from,
      to,
      lane,
      before: firstDay < days[0]!,
      after: lastDay > days[days.length - 1]!,
    });
  }

  // Within a day, bookings that overlap share the width in lanes.
  for (const list of timed.values()) {
    let cluster: Timed[] = [];
    let clusterEnd = -1;
    const lanesEnd: number[] = [];
    const close = () => {
      const lanes = Math.max(...cluster.map((item) => item.lane)) + 1;
      for (const item of cluster) item.lanes = lanes;
      cluster = [];
      lanesEnd.length = 0;
    };
    for (const item of list) {
      if (cluster.length > 0 && item.top >= clusterEnd) close();
      let lane = lanesEnd.findIndex((busyTo) => busyTo <= item.top);
      if (lane === -1) lane = lanesEnd.length;
      lanesEnd[lane] = item.top + item.height;
      item.lane = lane;
      cluster.push(item);
      clusterEnd = Math.max(clusterEnd, item.top + item.height);
    }
    if (cluster.length > 0) close();
  }
  return { timed, spanning, spanLanes: spanLanes.length };
}

/** Minutes past midnight now, kept current each minute. */
function useNowMinutes(timezone: string | undefined) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return { day: dateKeyOf(now, timezone), minutes: minutesOfDay(now, timezone) };
}

/**
 * A week (Sunday to Saturday) or a single day, hour by hour: bookings within
 * a day sit at their times, and those over several days run across the top.
 */
export function TimeGridView({ state, timezone, go, filter, today, onAdd }: ViewProps) {
  const single = state.view === 'day';
  const first = single ? state.date : weekStart(state.date);
  const days = single
    ? [state.date]
    : Array.from({ length: 7 }, (_, offset) => addDays(first, offset));
  const bookings = useBookingWindow(state.branch, days[0]!, days[days.length - 1]!, timezone);
  const shown = (bookings.data?.items ?? []).filter((booking) => passes(booking, filter));
  const { timed, spanning, spanLanes } = layout(shown, days, timezone);
  const now = useNowMinutes(timezone);
  // "9 AM" rather than "9:00 AM", so a whole period fits a narrow column.
  const shortTime = (iso: string) => formatTime(iso, timezone).replace(':00', '');
  const shortDay = (iso: string) =>
    new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: timezone }).format(
      new Date(iso),
    );
  /** For a bar: "Dec 13, 9 AM – Dec 16, 9 AM". */
  const spanWhen = (booking: BookingSummary) =>
    `${shortDay(booking.startsAt)}, ${shortTime(booking.startsAt)} – ${shortDay(booking.endsAt)}, ${shortTime(booking.endsAt)}`;
  const scroller = useRef<HTMLDivElement>(null);

  // Opens on the working day: 07:00, or earlier when something is booked earlier.
  const earliest = Math.min(
    OPEN_AT_HOUR * HOUR_PX,
    ...[...timed.values()].flat().map((item) => item.top - HOUR_PX / 2),
  );
  const ready = bookings.data !== undefined;
  const windowKey = `${state.branch}:${days[0]}:${single}`;
  useEffect(() => {
    if (ready && scroller.current) scroller.current.scrollTop = Math.max(earliest - 12, 0);
    // Only when a new set of days has loaded, not on every refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [windowKey, ready]);

  const columns = `4rem repeat(${days.length}, minmax(${single ? '0' : '6.5rem'}, 1fr))`;
  const addFromBackground = (day: string) => (event: MouseEvent<HTMLDivElement>) => {
    // Only a click on the empty grid, not on a booking inside it.
    if (onAdd && event.target === event.currentTarget && day >= today) onAdd(day);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto rounded-xl border border-border">
        <div
          className={cn(!single && 'min-w-[48rem]', bookings.isPlaceholderData && 'opacity-60')}
          aria-busy={bookings.isPending || bookings.isPlaceholderData}
        >
          {/* Day headings. */}
          <div
            className="grid border-b border-border bg-muted/40"
            style={{ gridTemplateColumns: columns }}
          >
            <div aria-hidden="true" />
            {days.map((day) => {
              const heading = dayHeading(day);
              return (
                <div
                  key={day}
                  className="flex items-center justify-center gap-1 border-l border-border px-2 py-2"
                >
                  <button
                    type="button"
                    disabled={single}
                    onClick={() => go({ view: 'day', date: day })}
                    aria-label={
                      single ? formatLongDate(day) : `${formatLongDate(day)}: open the day`
                    }
                    aria-current={day === today ? 'date' : undefined}
                    className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:hover:bg-transparent"
                  >
                    <span className="text-xs font-medium uppercase text-muted-foreground">
                      {heading.weekday}
                    </span>
                    <span
                      className={cn(
                        'flex size-8 items-center justify-center rounded-full text-base font-semibold tabular-nums',
                        day === today && 'bg-primary text-primary-foreground',
                      )}
                    >
                      {heading.day}
                    </span>
                  </button>
                  {onAdd && day >= today && (
                    <button
                      type="button"
                      aria-label={`Add on ${formatLongDate(day)}`}
                      aria-haspopup="dialog"
                      onClick={() => onAdd(day)}
                      className="flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Plus aria-hidden="true" className="size-4" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Bookings over more than one day. */}
          <div className="grid border-b border-border" style={{ gridTemplateColumns: columns }}>
            <div className="flex items-start justify-end px-2 py-2 text-[0.6875rem] leading-tight text-muted-foreground">
              Multi-day
            </div>
            <div
              className="relative border-l border-border"
              style={{
                gridColumn: `2 / span ${days.length}`,
                height: `${Math.max(spanLanes, 1) * BAR_REM + 0.5}rem`,
              }}
            >
              {spanning.length === 0 && ready && (
                <p className="px-3 py-2 text-xs text-muted-foreground">
                  Nothing runs over more than one day.
                </p>
              )}
              {spanning.map((item) => (
                <Link
                  key={item.booking.id}
                  href={`/app/bookings/${item.booking.id}`}
                  title={`${item.booking.reference} · ${item.booking.customer.displayName} · ${BOOKING_STATUS_LABELS[item.booking.status]} · ${formatPeriod(item.booking.startsAt, item.booking.endsAt, timezone)}`}
                  className={cn(
                    'absolute flex min-w-0 flex-col justify-center gap-px border px-2 text-xs leading-tight hover:brightness-95 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    item.before ? 'rounded-l-none border-l-0' : 'rounded-l-md',
                    item.after ? 'rounded-r-none border-r-0' : 'rounded-r-md',
                    bookingBarClasses(item.booking.status),
                  )}
                  style={{
                    left: `calc(${(item.from / days.length) * 100}% + ${item.before ? 0 : 4}px)`,
                    width: `calc(${((item.to - item.from + 1) / days.length) * 100}% - ${(item.before ? 0 : 4) + (item.after ? 0 : 4)}px)`,
                    top: `${item.lane * BAR_REM + 0.25}rem`,
                    height: `${BAR_REM - 0.25}rem`,
                  }}
                >
                  <span className="truncate text-[0.6875rem] tabular-nums opacity-80">
                    {item.before && <span aria-hidden="true">← </span>}
                    {spanWhen(item.booking)}
                    {item.after && <span aria-hidden="true"> →</span>}
                  </span>
                  <span className="truncate font-semibold">
                    {item.booking.customer.displayName}
                  </span>
                  <span className="truncate text-[0.6875rem] opacity-75">
                    {item.booking.itemSummary || item.booking.reference}
                  </span>
                  <span className="sr-only">
                    , {item.booking.reference}, {BOOKING_STATUS_LABELS[item.booking.status]},{' '}
                    {formatPeriod(item.booking.startsAt, item.booking.endsAt, timezone)}
                  </span>
                </Link>
              ))}
            </div>
          </div>

          {/* The hours. */}
          <div ref={scroller} className="max-h-[36rem] overflow-y-auto scrollbar-visible">
            <div className="grid" style={{ gridTemplateColumns: columns, height: DAY_PX }}>
              <div className="relative" aria-hidden="true">
                {Array.from({ length: 23 }, (_, hour) => (
                  <span
                    key={hour}
                    className="absolute right-2 -translate-y-1/2 text-[0.6875rem] text-muted-foreground"
                    style={{ top: (hour + 1) * HOUR_PX }}
                  >
                    {hourLabel(hour + 1)}
                  </span>
                ))}
              </div>
              {days.map((day) => {
                const items = timed.get(day) ?? [];
                return (
                  <section
                    key={day}
                    aria-label={formatLongDate(day)}
                    className={cn(
                      'relative border-l border-border',
                      day === today && 'bg-primary/[0.03]',
                      onAdd && day >= today && 'cursor-cell',
                    )}
                    onClick={addFromBackground(day)}
                    style={{
                      backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${HOUR_PX - 1}px, var(--border) ${HOUR_PX - 1}px, var(--border) ${HOUR_PX}px)`,
                    }}
                  >
                    {bookings.isPending && (
                      <Skeleton className="absolute inset-x-2 top-[24rem] h-16" />
                    )}
                    <ul>
                      {items.map((item) => {
                        const { booking } = item;
                        // Each further line needs its own room, so a short booking shows only what fits.
                        const lines = Math.floor((item.height - 6) / 15);
                        return (
                          <li
                            key={booking.id}
                            className="absolute px-0.5"
                            style={{
                              top: item.top,
                              height: item.height,
                              left: `${(item.lane / item.lanes) * 100}%`,
                              width: `${100 / item.lanes}%`,
                            }}
                          >
                            <div className="h-full rounded-md bg-card">
                              <Link
                                href={`/app/bookings/${booking.id}`}
                                title={`${booking.reference} · ${booking.customer.displayName} · ${BOOKING_STATUS_LABELS[booking.status]} · ${formatPeriod(booking.startsAt, booking.endsAt, timezone)}`}
                                className={cn(
                                  'flex h-full flex-col gap-px overflow-hidden rounded-md border border-l-[3px] px-1.5 py-1 text-xs leading-tight hover:brightness-95 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                  bookingBarClasses(booking.status),
                                )}
                              >
                                {lines >= 2 && (
                                  <span className="truncate text-[0.6875rem] tabular-nums opacity-80">
                                    {shortTime(booking.startsAt)} – {shortTime(booking.endsAt)}
                                  </span>
                                )}
                                <span className="truncate font-semibold">
                                  {booking.customer.displayName}
                                </span>
                                {lines >= 3 && (
                                  <span className="truncate text-[0.6875rem] opacity-75">
                                    {booking.itemSummary || booking.reference}
                                  </span>
                                )}
                                {single && lines >= 4 && (
                                  <span className="truncate opacity-70">
                                    {booking.reference} · {BOOKING_STATUS_LABELS[booking.status]}
                                  </span>
                                )}
                                <span className="sr-only">
                                  , {booking.reference}, {BOOKING_STATUS_LABELS[booking.status]},{' '}
                                  {formatPeriod(booking.startsAt, booking.endsAt, timezone)}
                                </span>
                              </Link>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                    {day === now.day && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
                        style={{ top: (now.minutes / 60) * HOUR_PX }}
                      >
                        <span className="-ml-1 size-2.5 rounded-full bg-destructive" />
                        <span className="h-0.5 flex-1 bg-destructive" />
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      <WindowNotes
        query={bookings}
        shown={shown.length}
        filter={filter}
        span={single ? 'this day' : 'this week'}
      />
    </div>
  );
}
