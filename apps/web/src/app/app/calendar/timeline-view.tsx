'use client';

import { BOOKING_STATUS_LABELS, type TimelineEntry, type TimelineRow } from '@rentflow/types';
import { EmptyState, Field, Select } from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CalendarClock, Layers, Plus, ScanBarcode, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { STATUS_LEGEND, TimezoneNote, bookingBarClasses } from '@/components/bookings/labels';
import {
  addDays,
  dateKeyOf,
  formatLongDate,
  formatTime,
  zonedInstant,
} from '@/components/bookings/time';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { api } from '@/lib/api';
import { useEffect, useRef } from 'react';
import { useAuth } from '@/lib/auth';
import { useAllProductOptions } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';
import { withQuery } from '@/lib/url-state';
import type { CalendarState } from './calendar';

const HOUR_MS = 60 * 60 * 1000;
/** Where the timeline opens on a day other than today: the start of a working morning. */
const OPEN_AT_HOUR = 7;

const ROW_ICONS: Record<TimelineRow['kind'], { icon: LucideIcon; tone: string }> = {
  ASSET: { icon: ScanBarcode, tone: 'bg-primary/10 text-primary' },
  RESOURCE: { icon: CalendarClock, tone: 'bg-chart-blue/15 text-chart-blue' },
  STOCK: { icon: Layers, tone: 'bg-success/15 text-success' },
};
const BLOCK_CLASSES = 'border-dashed border-foreground/50 bg-muted text-foreground';

interface ViewProps {
  state: CalendarState;
  timezone: string | undefined;
  go: (patch: Partial<CalendarState>) => void;
}

interface Placed {
  entry: TimelineEntry;
  lane: number;
  /** Position and width within the day, in percent. */
  left: number;
  width: number;
}

/** Puts entries side by side in time, stacking those that overlap into lanes. */
function place(entries: readonly TimelineEntry[], from: number, to: number) {
  const lanes: number[] = [];
  const placed: Placed[] = [];
  const ordered = [...entries].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  for (const entry of ordered) {
    const start = Math.max(Date.parse(entry.startsAt), from);
    const end = Math.min(Date.parse(entry.endsAt), to);
    if (end <= start) continue;
    let lane = lanes.findIndex((busyUntil) => busyUntil <= start);
    if (lane === -1) lane = lanes.length;
    lanes[lane] = end;
    placed.push({
      entry,
      lane,
      left: ((start - from) / (to - from)) * 100,
      width: ((end - start) / (to - from)) * 100,
    });
  }
  return { placed, lanes: Math.max(lanes.length, 1) };
}

function hourLabel(time: number, timeZone: string | undefined): string {
  try {
    return new Intl.DateTimeFormat('en-PH', { hour: 'numeric', timeZone }).format(new Date(time));
  } catch {
    return new Intl.DateTimeFormat('en-PH', { hour: 'numeric' }).format(new Date(time));
  }
}

function rowKind(row: TimelineRow): string {
  if (row.kind === 'STOCK') return `${row.capacity.toLocaleString()} in stock`;
  return row.kind === 'ASSET' ? row.product.name : `${row.product.name} · resource`;
}

function Bar({ item, timezone }: { item: Placed; timezone: string }) {
  const { entry } = item;
  const times = `${formatTime(entry.startsAt, timezone)} – ${formatTime(entry.endsAt, timezone)}`;
  const style = {
    left: `${item.left}%`,
    width: `${item.width}%`,
    top: `${item.lane * 2.25 + 0.375}rem`,
  };
  const classes =
    'absolute z-10 h-8 min-w-1.5 truncate rounded-md border border-l-[3px] px-2 text-xs leading-[1.875rem]';
  if (!entry.booking) {
    const text = `Blocked${entry.reason ? `: ${entry.reason}` : ''}`;
    return (
      <div style={style} title={`${text} · ${times}`} className={`${classes} ${BLOCK_CLASSES}`}>
        {text}
        <span className="sr-only">, {times}</span>
      </div>
    );
  }
  const { booking } = entry;
  const quantity = entry.kind === 'QUANTITY' ? ` × ${entry.quantity.toLocaleString()}` : '';
  return (
    <Link
      href={`/app/bookings/${booking.id}`}
      style={style}
      title={`${booking.reference} · ${booking.customerName}${quantity} · ${BOOKING_STATUS_LABELS[booking.status]} · ${times}`}
      className={`${classes} hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${bookingBarClasses(booking.status)}`}
    >
      <span className="font-semibold">{booking.customerName}</span>
      {quantity}
      <span className="opacity-75"> · {booking.reference}</span>
      <span className="sr-only">
        , {BOOKING_STATUS_LABELS[booking.status]}, {times}
      </span>
    </Link>
  );
}

/** One day at a branch: every asset, resource, and stock row with what occupies it, hour by hour. */
export function TimelineView({ state, timezone, go }: ViewProps) {
  const { can } = useAuth();
  const canCreate = can('bookings.create');
  const canBrowse = can('catalog.read');
  const products = useAllProductOptions({ enabled: canBrowse });

  const from = zonedInstant(state.date, 0, timezone).getTime();
  const to = zonedInstant(addDays(state.date, 1), 0, timezone).getTime();
  const query = {
    branchId: state.branch,
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    ...(state.product ? { productId: state.product } : {}),
  };
  const timeline = useQuery({
    queryKey: queryKeys.bookings.timeline(query),
    queryFn: ({ signal }) => api.availability.timeline(query, { signal }),
    placeholderData: keepPreviousData,
  });

  const tz = timeline.data?.timezone ?? timezone ?? 'UTC';
  const today = dateKeyOf(new Date(), timezone);
  // 23 or 25 on the days the clocks change.
  const hours = Array.from({ length: Math.round((to - from) / HOUR_MS) }, (_, index) => index);
  const hourWidth = 100 / hours.length;
  // The row's "Book" action: 09:00 on the day shown, or the next full hour today.
  const defaultStart =
    state.date === today
      ? Math.ceil(Date.now() / HOUR_MS) * HOUR_MS
      : zonedInstant(state.date, 9 * 60, timezone).getTime();

  const now = Date.now();
  const nowPercent = now >= from && now < to ? ((now - from) / (to - from)) * 100 : null;
  const scroller = useRef<HTMLDivElement>(null);
  const ready = Boolean(timeline.data);
  useEffect(() => {
    const box = scroller.current;
    if (!box || !ready) return;
    const unitColumn = box.querySelector<HTMLElement>('[data-unit-column]')?.offsetWidth ?? 0;
    const hoursWidth = box.scrollWidth - unitColumn;
    const openAt = nowPercent !== null ? Math.max(nowPercent / 100 - 1 / 24, 0) : OPEN_AT_HOUR / 24;
    box.scrollLeft = openAt * hoursWidth;
    // Only when the day or branch changes, not on every refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, state.date, state.branch]);

  const bookHref = (row: TimelineRow, start: number) =>
    withQuery('/app/bookings/new', {
      branchId: state.branch,
      productId: row.product.id,
      unitId: row.kind === 'STOCK' ? undefined : row.id,
      startsAt: new Date(start).toISOString(),
      // A court is booked by the hour; most other things by the day.
      endsAt: new Date(start + (row.kind === 'RESOURCE' ? HOUR_MS : 24 * HOUR_MS)).toISOString(),
    });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {canBrowse && (
          <Field label="Product" className="w-full sm:w-56">
            {(props) => (
              <Select
                key={products.data?.items.length ?? 0}
                {...props}
                value={state.product ?? ''}
                onChange={(event) => go({ product: event.target.value || undefined })}
              >
                <option value="">All products</option>
                {(products.data?.items ?? [])
                  .filter(
                    (product) => product.status !== 'ARCHIVED' || product.id === state.product,
                  )
                  .map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.name}
                    </option>
                  ))}
              </Select>
            )}
          </Field>
        )}
      </div>

      {!timeline.data ? (
        timeline.isPending ? (
          <RowsSkeleton label="Loading the timeline" rows={6} />
        ) : (
          <ErrorState
            subject="the timeline"
            error={timeline.error}
            onRetry={() => void timeline.refetch()}
            retrying={timeline.isFetching}
          />
        )
      ) : timeline.data.rows.length === 0 ? (
        <EmptyState
          icon={<CalendarClock />}
          title={
            state.product ? 'This product has nothing at this branch' : 'Nothing to schedule yet'
          }
          description="Assets, resources, and stock held at this branch each get a row here."
          className="rounded-md border border-dashed border-border"
        />
      ) : (
        <>
          {/* Scrolls sideways inside its own box; the page itself never does. */}
          <div
            ref={scroller}
            className={`overflow-x-auto rounded-xl border border-border ${
              timeline.isPlaceholderData ? 'opacity-60' : ''
            }`}
            aria-busy={timeline.isPlaceholderData}
            role="region"
            aria-label={`Timeline for ${formatLongDate(state.date)}`}
            tabIndex={0}
          >
            <div className="min-w-[110rem]">
              <div className="flex border-b border-border bg-muted/60 text-xs font-medium text-muted-foreground">
                <div
                  data-unit-column
                  className="sticky left-0 z-20 w-40 shrink-0 border-r border-border bg-muted px-3 py-2 uppercase tracking-wide sm:w-56"
                >
                  Unit
                </div>
                <div className="relative flex min-w-0 flex-1" aria-hidden="true">
                  {hours.map((hour) => (
                    <div
                      key={hour}
                      style={{ width: `${hourWidth}%` }}
                      className="whitespace-nowrap border-r border-border px-1.5 py-2 tabular-nums last:border-r-0"
                    >
                      {hourLabel(from + hour * HOUR_MS, tz)}
                    </div>
                  ))}
                  {nowPercent !== null && (
                    <span
                      className="absolute bottom-0 size-2 -translate-x-1/2 translate-y-1/2 rounded-full bg-destructive"
                      style={{ left: `${nowPercent}%` }}
                    />
                  )}
                </div>
              </div>
              {timeline.data.rows.map((row) => {
                const { placed, lanes } = place(row.entries, from, to);
                return (
                  <div
                    key={`${row.kind}-${row.id}`}
                    className="flex border-b border-border last:border-b-0"
                  >
                    <div className="sticky left-0 z-20 flex w-40 shrink-0 items-center gap-2.5 border-r border-border bg-card px-3 py-2 sm:w-56">
                      {(() => {
                        const { icon: Icon, tone } = ROW_ICONS[row.kind];
                        return (
                          <span
                            aria-hidden="true"
                            className={`hidden size-8 shrink-0 items-center justify-center rounded-lg sm:inline-flex ${tone}`}
                          >
                            <Icon className="size-4" />
                          </span>
                        );
                      })()}
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-sm font-medium" title={row.label}>
                          {row.label}
                        </span>
                        <span
                          className="truncate text-xs text-muted-foreground"
                          title={rowKind(row)}
                        >
                          {rowKind(row)}
                        </span>
                      </span>
                      {canCreate && (
                        <Link
                          href={bookHref(row, defaultStart)}
                          aria-label={`Book ${row.label}`}
                          className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-primary/30 px-2 py-0.5 text-xs font-medium text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Plus aria-hidden="true" className="size-3" />
                          Book
                        </Link>
                      )}
                    </div>
                    <div
                      className="relative min-w-0 flex-1"
                      style={{ minHeight: `${lanes * 2.25 + 0.75}rem` }}
                    >
                      <div className="absolute inset-0 flex">
                        {hours.map((hour) => {
                          const start = from + hour * HOUR_MS;
                          const cell = 'border-r border-border last:border-r-0';
                          return canCreate ? (
                            <Link
                              key={hour}
                              href={bookHref(row, start)}
                              style={{ width: `${hourWidth}%` }}
                              aria-label={`Book ${row.label} from ${formatTime(new Date(start).toISOString(), tz)}`}
                              className={`${cell} hover:bg-primary/10 focus-visible:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring`}
                            />
                          ) : (
                            <div key={hour} style={{ width: `${hourWidth}%` }} className={cell} />
                          );
                        })}
                      </div>
                      {nowPercent !== null && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-y-0 z-20 w-0.5 -translate-x-1/2 bg-destructive/70"
                          style={{ left: `${nowPercent}%` }}
                        />
                      )}
                      {placed.map((item) => (
                        <Bar key={item.entry.allocationId} item={item} timezone={tz} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {STATUS_LEGEND.map((status) => (
                <li key={status} className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className={`size-3 rounded-sm border ${bookingBarClasses(status)}`}
                  />
                  {BOOKING_STATUS_LABELS[status]}
                </li>
              ))}
              <li className="flex items-center gap-1.5">
                <span aria-hidden="true" className={`size-3 rounded-sm border ${BLOCK_CLASSES}`} />
                Blocked time
              </li>
            </ul>
            <p className="text-xs text-muted-foreground">
              Bars cover the time kept free for a booking, including preparation, cleaning, and
              late-return time.
              {canCreate && ' Click an empty hour, or Book, to start a booking there.'}
            </p>
            <TimezoneNote timezone={tz} />
          </div>
        </>
      )}
    </div>
  );
}
