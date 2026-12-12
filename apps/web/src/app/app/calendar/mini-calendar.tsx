'use client';

import { cn } from '@rentflow/ui';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  addMonths,
  CALENDAR_DAY_NAMES,
  formatLongDate,
  formatMonth,
  monthGrid,
  weekStart,
} from '@/components/bookings/time';

/**
 * A small month to jump to a day. The day or week the calendar shows is
 * marked, and its month follows the calendar while it can be paged on its own.
 */
export function MiniCalendar({
  date,
  today,
  highlight,
  onPick,
}: {
  date: string;
  today: string;
  /** What the main calendar shows of `date`: its day, its week, or its month. */
  highlight: 'day' | 'week' | 'month';
  onPick: (day: string) => void;
}) {
  const [month, setMonth] = useState(date.slice(0, 7));
  useEffect(() => setMonth(date.slice(0, 7)), [date]);
  const days = monthGrid(`${month}-01`);
  const week = weekStart(date);
  const marked = (day: string) =>
    highlight === 'day'
      ? day === date
      : highlight === 'week'
        ? weekStart(day) === week
        : day.slice(0, 7) === date.slice(0, 7);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold" aria-live="polite">
          {formatMonth(`${month}-01`)}
        </p>
        <div className="flex gap-0.5">
          <button
            type="button"
            aria-label="Previous month in the small calendar"
            onClick={() => setMonth(addMonths(`${month}-01`, -1).slice(0, 7))}
            className="flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
          </button>
          <button
            type="button"
            aria-label="Next month in the small calendar"
            onClick={() => setMonth(addMonths(`${month}-01`, 1).slice(0, 7))}
            className="flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronRight aria-hidden="true" className="size-4" />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-y-0.5 text-center">
        {CALENDAR_DAY_NAMES.map((name) => (
          <span
            key={name}
            aria-hidden="true"
            className="py-1 text-[0.6875rem] font-medium text-muted-foreground"
          >
            {name.slice(0, 1)}
          </span>
        ))}
        {days.map((day) => {
          const outside = day.slice(0, 7) !== month;
          const on = marked(day);
          return (
            <button
              key={day}
              type="button"
              onClick={() => onPick(day)}
              aria-label={formatLongDate(day)}
              aria-current={day === today ? 'date' : undefined}
              aria-pressed={on && highlight !== 'month'}
              className={cn(
                'mx-auto flex size-8 items-center justify-center rounded-full text-xs tabular-nums hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                outside && 'text-muted-foreground/60',
                on && highlight !== 'month' && 'bg-primary/12 font-semibold text-primary',
                day === date &&
                  highlight === 'day' &&
                  'bg-primary text-primary-foreground hover:bg-primary/90',
                day === today && !(day === date && highlight === 'day') && 'ring-1 ring-primary',
              )}
            >
              {Number(day.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}
