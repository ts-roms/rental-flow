'use client';

import { Button, Card, Checkbox, cn, EmptyState, Field, Select, Skeleton } from '@rentflow/ui';
import {
  CalendarOff,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Rows3,
  Store,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useId, useState } from 'react';
import { DayActions, defaultStartOn } from '@/components/bookings/day-actions';
import { bookingBarClasses, TimezoneNote } from '@/components/bookings/labels';
import {
  addDays,
  addMonths,
  dateKeyOf,
  formatLongDate,
  formatMonth,
  isDateKey,
  weekStart,
} from '@/components/bookings/time';
import { useActiveBranches } from '@/components/inventory/use-active-branches';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { useAuth } from '@/lib/auth';
import { parseChoice, parseId, withQuery } from '@/lib/url-state';
import { BlocksView } from './blocks-view';
import { MiniCalendar } from './mini-calendar';
import { MonthView } from './month-view';
import { TimeGridView } from './time-grid-view';
import { TimelineView } from './timeline-view';
import { STATUS_GROUPS, type BookingFilter, type StatusGroup } from './use-booking-window';

const VIEWS = ['month', 'week', 'day', 'timeline', 'blocks'] as const;
type View = (typeof VIEWS)[number];
/** The three calendar ranges, side by side in one switch. */
const RANGES = [
  { view: 'month', label: 'Month' },
  { view: 'week', label: 'Week' },
  { view: 'day', label: 'Day' },
] as const;
/** The other ways to look at the branch, beside the switch. */
const OTHER_VIEWS: readonly { view: View; label: string; icon: LucideIcon }[] = [
  { view: 'timeline', label: 'By unit', icon: Rows3 },
  { view: 'blocks', label: 'Blocked time', icon: CalendarOff },
];
const VIEW_LABELS: Record<View, string> = {
  month: 'Month',
  week: 'Week',
  day: 'Day',
  timeline: 'By unit',
  blocks: 'Blocked time',
};

/** What the calendar shows, as kept in the query string. */
export interface CalendarState {
  view: View;
  branch: string;
  /** A day of what is shown: the day, a day of the week, or a day of the month. */
  date: string;
  /** The product the "By unit" view is limited to. */
  product: string | undefined;
  /** Whether cancelled, rejected, expired, and no-show bookings are shown. */
  closed: boolean;
  /** Colour groups hidden by the reader. */
  hide: StatusGroup[];
}

export interface ViewProps {
  state: CalendarState;
  timezone: string | undefined;
  go: (patch: Partial<CalendarState>) => void;
  filter: BookingFilter;
  today: string;
  /** Opens what can be added on a day; absent for those who may not add. */
  onAdd?: (day: string) => void;
}

const rangeFormat = new Intl.DateTimeFormat('en-PH', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

/** The heading of what is shown: "December 2026", "Dec 6 – 12, 2026", or a full date. */
function titleOf(state: CalendarState): string {
  switch (state.view) {
    case 'month':
      return formatMonth(state.date);
    case 'week': {
      const first = weekStart(state.date);
      return rangeFormat.formatRange(
        new Date(`${first}T00:00:00Z`),
        new Date(`${addDays(first, 6)}T00:00:00Z`),
      );
    }
    case 'blocks':
      return 'Blocked time';
    default:
      return formatLongDate(state.date);
  }
}

/** The date one step back or forward in the view: a month, a week, or a day. */
function step(state: CalendarState, direction: 1 | -1): string {
  if (state.view === 'month') return addMonths(state.date, direction);
  return addDays(state.date, state.view === 'week' ? 7 * direction : direction);
}

const STEP_NAMES: Partial<Record<View, string>> = {
  month: 'month',
  week: 'week',
  day: 'day',
  timeline: 'day',
};

function CalendarView() {
  const { can, session } = useAuth();
  const { params, show } = useUrlView();
  const { branches, ready } = useActiveBranches();
  const closedId = useId();
  const [addOn, setAddOn] = useState<string | null>(null);

  if (!can('branches.read')) {
    return (
      <Card>
        <EmptyState
          icon={<Store />}
          title="The calendar is shown per branch"
          description="Your role cannot see branches, so there is none to choose. Ask an owner or administrator for access to branches."
        />
      </Card>
    );
  }
  if (!ready) {
    return (
      <Card className="p-5">
        <div role="status" aria-label="Loading the calendar" className="flex flex-col gap-3">
          <Skeleton className="h-9 w-64" />
          <Skeleton className="h-96 w-full" />
        </div>
      </Card>
    );
  }
  const branch =
    branches.find((option) => option.id === parseId(params.get('branch'))) ??
    branches.find((option) => option.isDefault) ??
    branches[0];
  if (!branch) {
    return (
      <Card>
        <EmptyState
          icon={<Store />}
          title="No branch is available to you"
          description="The calendar shows the bookings of one branch at a time."
        />
      </Card>
    );
  }

  const timezone = branch.timezone ?? session?.tenant?.timezone;
  const today = dateKeyOf(new Date(), timezone);
  const given = params.get('date');
  const groups = STATUS_GROUPS.map((group) => group.key) as StatusGroup[];
  const state: CalendarState = {
    view: parseChoice(params.get('view'), VIEWS) ?? 'month',
    branch: branch.id,
    date: isDateKey(given) ? given : today,
    product: parseId(params.get('product')),
    closed: params.get('closed') === '1',
    hide: (params.get('hide') ?? '')
      .split(',')
      .filter((key): key is StatusGroup => (groups as string[]).includes(key)),
  };
  const go = (patch: Partial<CalendarState>) => {
    const next = { ...state, ...patch };
    show({
      view: next.view === 'month' ? undefined : next.view,
      branch: next.branch,
      date: next.date,
      product: next.view === 'timeline' ? next.product : undefined,
      closed: next.closed ? '1' : undefined,
      hide: next.hide.length > 0 ? next.hide.join(',') : undefined,
    });
  };
  const filter: BookingFilter = { hidden: new Set(state.hide), closed: state.closed };
  const viewProps: ViewProps = {
    state,
    timezone,
    go,
    filter,
    today,
    onAdd: can('bookings.manage') ? setAddOn : undefined,
  };
  const stepName = STEP_NAMES[state.view];
  const start = defaultStartOn(state.date < today ? today : state.date, today, timezone);
  const newBookingHref = withQuery('/app/bookings/new', {
    branchId: branch.id,
    startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + 24 * 60 * 60 * 1000).toISOString(),
  });

  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
      <Card className="order-last flex flex-col gap-6 rounded-2xl p-5 lg:sticky lg:top-20 lg:order-none">
        {can('bookings.create') && (
          <Button asChild className="w-full rounded-full">
            <Link href={newBookingHref}>
              <CalendarPlus aria-hidden="true" />
              New booking
            </Link>
          </Button>
        )}
        <MiniCalendar
          date={state.date}
          today={today}
          highlight={state.view === 'week' ? 'week' : state.view === 'month' ? 'month' : 'day'}
          // Picking a day from Blocked time opens that day's calendar.
          onPick={(day) => go({ date: day, view: state.view === 'blocks' ? 'day' : state.view })}
        />
        <Field label="Branch">
          {(props) => (
            <Select
              {...props}
              value={branch.id}
              // A product filter belongs to the branch it was chosen for.
              onChange={(event) => go({ branch: event.target.value, product: undefined })}
            >
              {branches.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {state.view !== 'blocks' && state.view !== 'timeline' && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Show</legend>
            {STATUS_GROUPS.map((group) => {
              const id = `${closedId}-${group.key}`;
              const on = !state.hide.includes(group.key);
              return (
                <div key={group.key} className="flex items-center gap-2.5">
                  <Checkbox
                    id={id}
                    checked={on}
                    onChange={() =>
                      go({
                        hide: on
                          ? [...state.hide, group.key]
                          : state.hide.filter((key) => key !== group.key),
                      })
                    }
                  />
                  <label htmlFor={id} className="flex items-center gap-2 text-sm">
                    <span
                      aria-hidden="true"
                      className={cn('size-3 rounded-sm border', bookingBarClasses(group.key))}
                    />
                    {group.label}
                  </label>
                </div>
              );
            })}
            <div className="flex items-center gap-2.5">
              <Checkbox
                id={closedId}
                checked={state.closed}
                onChange={(event) => go({ closed: event.target.checked })}
              />
              <label htmlFor={closedId} className="flex items-center gap-2 text-sm">
                <span
                  aria-hidden="true"
                  className={cn('size-3 rounded-sm border', bookingBarClasses('CANCELLED'))}
                />
                Cancelled and no-shows
              </label>
            </div>
          </fieldset>
        )}
        <TimezoneNote timezone={timezone} />
      </Card>

      <Card className="min-w-0 rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {stepName && (
              <>
                <Button
                  variant="outline"
                  className="rounded-full"
                  onClick={() => go({ date: today })}
                >
                  Today
                </Button>
                <div className="flex">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="rounded-full"
                    aria-label={`Previous ${stepName}`}
                    onClick={() => go({ date: step(state, -1) })}
                  >
                    <ChevronLeft aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="rounded-full"
                    aria-label={`Next ${stepName}`}
                    onClick={() => go({ date: step(state, 1) })}
                  >
                    <ChevronRight aria-hidden="true" />
                  </Button>
                </div>
              </>
            )}
            <h2 className="truncate text-lg font-semibold tracking-tight" aria-live="polite">
              {titleOf(state)}
            </h2>
          </div>
          <div
            role="tablist"
            aria-label="Calendar views"
            className="flex flex-wrap items-center gap-2"
          >
            <div className="inline-flex rounded-full border border-border bg-muted/50 p-0.5">
              {RANGES.map((range) => (
                <button
                  key={range.view}
                  type="button"
                  role="tab"
                  aria-selected={state.view === range.view}
                  onClick={() => go({ view: range.view })}
                  className={cn(
                    'rounded-full px-4 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    state.view === range.view && 'bg-card text-foreground shadow-xs',
                  )}
                >
                  {range.label}
                </button>
              ))}
            </div>
            {OTHER_VIEWS.map((other) => (
              <button
                key={other.view}
                type="button"
                role="tab"
                aria-selected={state.view === other.view}
                onClick={() => go({ view: other.view })}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  state.view === other.view
                    ? 'border-primary/30 bg-primary/10 text-primary'
                    : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <other.icon aria-hidden="true" className="size-4" />
                {other.label}
              </button>
            ))}
          </div>
        </div>
        <div role="tabpanel" aria-label={VIEW_LABELS[state.view]} className="p-5">
          {state.view === 'month' && <MonthView {...viewProps} />}
          {(state.view === 'week' || state.view === 'day') && <TimeGridView {...viewProps} />}
          {state.view === 'timeline' && <TimelineView state={state} timezone={timezone} go={go} />}
          {state.view === 'blocks' && (
            <BlocksView
              branch={branch}
              timezone={timezone}
              canManage={can('bookings.manage')}
              // A day picked in a calendar arrives here to be blocked.
              addOn={params.get('add') === '1' ? state.date : undefined}
              onAddClosed={() => go({})}
            />
          )}
        </div>
      </Card>

      <DayActions
        day={addOn}
        today={today}
        timezone={timezone}
        branchId={branch.id}
        onClose={() => setAddOn(null)}
      />
    </div>
  );
}

export function Calendar() {
  return (
    <>
      <PageHeader
        title="Calendar"
        description="What is booked at a branch, by month, week or day, unit by unit, and time taken out of booking."
      />
      <RequirePermission permission="bookings.read">
        <CalendarView />
      </RequirePermission>
    </>
  );
}
