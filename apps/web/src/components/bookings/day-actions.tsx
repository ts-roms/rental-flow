'use client';

import { cn, Dialog } from '@rentflow/ui';
import { CalendarPlus, CalendarX, ChevronRight, Clock, Plus } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { withQuery } from '@/lib/url-state';
import { formatLongDate, zonedInstant } from './time';

const HOUR_MS = 60 * 60 * 1000;

/** When something added on a day starts: 09:00, or the next full hour today. */
export function defaultStartOn(day: string, today: string, timezone: string | undefined): Date {
  return day === today
    ? new Date(Math.ceil(Date.now() / HOUR_MS) * HOUR_MS)
    : zonedInstant(day, 9 * 60, timezone);
}

/** The empty part of a day in a calendar grid, which opens what can be added on it. */
export function DayAddButton({ day, onOpen }: { day: string; onOpen: (day: string) => void }) {
  return (
    <button
      type="button"
      aria-label={`Add on ${formatLongDate(day)}`}
      aria-haspopup="dialog"
      onClick={() => onOpen(day)}
      className="group flex min-h-5 flex-1 items-center justify-center rounded text-muted-foreground hover:bg-muted focus-visible:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Plus
        aria-hidden="true"
        className="size-3.5 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
      />
    </button>
  );
}

function Action({
  href,
  icon,
  title,
  detail,
}: {
  href: string;
  icon: ReactNode;
  title: string;
  detail: string;
}) {
  return (
    <li>
      <Link
        href={href}
        className={cn(
          'flex items-center gap-3 rounded-lg border border-border p-3 hover:bg-muted',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        )}
      >
        <span
          aria-hidden="true"
          className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary [&_svg]:size-4"
        >
          {icon}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-semibold">{title}</span>
          <span className="text-xs text-muted-foreground">{detail}</span>
        </span>
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </Link>
    </li>
  );
}

interface DayActionsProps {
  /** The day chosen, or null while nothing is. */
  day: string | null;
  today: string;
  timezone: string | undefined;
  /** The branch the calendar shows; none where it shows every branch. */
  branchId?: string;
  onClose: () => void;
}

/** What can be started on a day picked in a calendar: a booking, blocked time, or its timeline. */
export function DayActions({ day, today, timezone, branchId, onClose }: DayActionsProps) {
  const start = day ? defaultStartOn(day, today, timezone) : null;
  return (
    <Dialog
      open={day !== null}
      onClose={onClose}
      size="sm"
      title={day ? formatLongDate(day) : ''}
      description="Choose what to add on this day."
    >
      {day && start && (
        <ul className="flex flex-col gap-2">
          <Action
            href={withQuery('/app/bookings/new', {
              branchId,
              startsAt: start.toISOString(),
              endsAt: new Date(start.getTime() + 24 * HOUR_MS).toISOString(),
            })}
            icon={<CalendarPlus />}
            title="New booking"
            detail="Opens the booking form with this day filled in."
          />
          <Action
            href={withQuery('/app/calendar', {
              view: 'blocks',
              branch: branchId,
              date: day,
              add: '1',
            })}
            icon={<CalendarX />}
            title="Block time"
            detail="Takes an asset or resource out of booking, for repairs or a private event."
          />
          <Action
            href={withQuery('/app/calendar', { view: 'timeline', branch: branchId, date: day })}
            icon={<Clock />}
            title="See the day by unit"
            detail="Shows each asset, resource and stock row on this day, hour by hour."
          />
        </ul>
      )}
    </Dialog>
  );
}
