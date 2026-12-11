'use client';

import type { StoreDayAvailability } from '@rentflow/types';
import { Alert, Button, Skeleton } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import {
  addMonths,
  dateKeyOf,
  formatLongDate,
  formatMonth,
  monthGrid,
} from '@/components/bookings/time';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { storeKeys } from '@/lib/store-keys';

type DayStatus = StoreDayAvailability['status'];

const STATUS_LABELS: Record<DayStatus, string> = {
  FREE: 'Free',
  LIMITED: 'Few left',
  FULL: 'Fully booked',
  CLOSED: 'Closed',
  PAST: 'Past',
};

/** Colour is backed by the day's label and the legend, never the only signal. */
const STATUS_CLASSES: Record<DayStatus, string> = {
  FREE: 'border-success/40 bg-success/10 text-success hover:bg-success/20',
  LIMITED: 'border-warning/40 bg-warning/15 text-warning hover:bg-warning/25',
  FULL: 'border-destructive/30 bg-destructive/10 text-destructive line-through',
  CLOSED: 'border-border bg-muted text-muted-foreground',
  PAST: 'border-transparent text-muted-foreground opacity-50',
};

/** The chosen day keeps its status colour and gains a ring, so its status stays readable. */
const CHOSEN_CLASSES = 'font-bold ring-2 ring-primary ring-offset-1 ring-offset-card';

const LEGEND: readonly DayStatus[] = ['FREE', 'LIMITED', 'FULL', 'CLOSED', 'PAST'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** How far ahead the calendar can be turned. */
const MONTHS_AHEAD = 24;

interface AvailabilityCalendarProps {
  slug: string;
  productId: string;
  variantId: string | null;
  branchId: string;
  /** The branch's time zone: days are days at the branch. */
  timezone: string;
  /** The chosen days, "YYYY-MM-DD", first and last. */
  selected: { from: string; to: string } | null;
  onPick: (dateKey: string) => void;
}

/**
 * One month of availability, a day at a time. Each month is asked for once and
 * kept: the API limits how often the calendar can be read.
 */
export function AvailabilityCalendar({
  slug,
  productId,
  variantId,
  branchId,
  timezone,
  selected,
  onPick,
}: AvailabilityCalendarProps) {
  const thisMonth = `${dateKeyOf(new Date(), timezone).slice(0, 7)}-01`;
  const [shown, setShown] = useState(selected ? `${selected.from.slice(0, 7)}-01` : thisMonth);
  const first = shown < thisMonth ? thisMonth : shown;
  const month = first.slice(0, 7);
  const lastMonth = addMonths(thisMonth, MONTHS_AHEAD);

  const query = { productId, variantId: variantId ?? undefined, branchId, month };
  const calendar = useQuery({
    queryKey: storeKeys.calendar(slug, query),
    queryFn: ({ signal }) => api.store(slug).calendar(query, { signal }),
    staleTime: 2 * 60_000,
  });
  const statusOf = new Map(calendar.data?.days.map((day) => [day.date, day.status]));

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3">
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Previous month"
          disabled={first <= thisMonth}
          onClick={() => setShown(addMonths(first, -1))}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <p className="text-sm font-bold tracking-tight" aria-live="polite">
          {formatMonth(first)}
        </p>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Next month"
          disabled={first >= lastMonth}
          onClick={() => setShown(addMonths(first, 1))}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>

      {calendar.isError ? (
        <Alert variant="danger" title="We could not load the calendar">
          <p>{errorMessage(calendar.error)}</p>
          <Button
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={() => void calendar.refetch()}
            disabled={calendar.isFetching}
          >
            Retry
          </Button>
        </Alert>
      ) : (
        <div
          role="group"
          aria-label={`Availability in ${formatMonth(first)}`}
          aria-busy={calendar.isPending}
          className="grid grid-cols-7 gap-1"
        >
          {WEEKDAYS.map((day) => (
            <span
              key={day}
              aria-hidden="true"
              className="pb-1 text-center text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground"
            >
              {day}
            </span>
          ))}
          {monthGrid(first).map((dateKey) => {
            if (dateKey.slice(0, 7) !== month) return <span key={dateKey} aria-hidden="true" />;
            if (calendar.isPending) return <Skeleton key={dateKey} className="aspect-square" />;
            const status = statusOf.get(dateKey) ?? 'CLOSED';
            const open = status === 'FREE' || status === 'LIMITED';
            const chosen = selected !== null && dateKey >= selected.from && dateKey <= selected.to;
            return (
              <button
                key={dateKey}
                type="button"
                disabled={!open}
                aria-pressed={chosen}
                aria-label={`${formatLongDate(dateKey)}: ${STATUS_LABELS[status]}`}
                onClick={() => onPick(dateKey)}
                className={`flex aspect-square items-center justify-center rounded-lg border text-sm font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed ${STATUS_CLASSES[status]} ${chosen ? CHOSEN_CLASSES : ''}`}
              >
                {Number(dateKey.slice(8))}
              </button>
            );
          })}
        </div>
      )}

      <ul
        aria-label="Legend"
        className="flex flex-wrap gap-x-3 gap-y-1.5 border-t border-border pt-3 text-xs"
      >
        {LEGEND.map((status) => (
          <li key={status} className="flex items-center gap-1.5 text-muted-foreground">
            <span
              aria-hidden="true"
              className={`inline-block size-3 rounded border ${STATUS_CLASSES[status].replace(/hover:\S+/g, '')}`}
            />
            {STATUS_LABELS[status]}
          </li>
        ))}
        <li className="flex items-center gap-1.5 text-muted-foreground">
          <span
            aria-hidden="true"
            className="inline-block size-3 rounded border border-border ring-2 ring-primary ring-offset-1 ring-offset-card"
          />
          Your choice
        </li>
      </ul>
    </div>
  );
}
