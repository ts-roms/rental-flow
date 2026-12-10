'use client';

import { Card, EmptyState, Field, Select, Skeleton } from '@rentflow/ui';
import { Store } from 'lucide-react';
import { dateKeyOf, isDateKey } from '@/components/bookings/time';
import { useActiveBranches } from '@/components/inventory/use-active-branches';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { useAuth } from '@/lib/auth';
import { parseChoice, parseId } from '@/lib/url-state';
import { BlocksView } from './blocks-view';
import { MonthView } from './month-view';
import { TimelineView } from './timeline-view';

const VIEWS = ['month', 'timeline', 'blocks'] as const;
type View = (typeof VIEWS)[number];
const VIEW_LABELS: Record<View, string> = {
  month: 'Month',
  timeline: 'Day timeline',
  blocks: 'Blocked time',
};

/** What the calendar shows, as kept in the query string. */
export interface CalendarState {
  view: View;
  branch: string;
  /** The day shown by the timeline; the month view shows its month. */
  date: string;
  product: string | undefined;
  /** Whether cancelled, rejected, expired, and no-show bookings are shown. */
  closed: boolean;
}

function CalendarView() {
  const { can, session } = useAuth();
  const { params, show } = useUrlView();
  const { branches, ready } = useActiveBranches();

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
          <Skeleton className="h-64 w-full" />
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
  const given = params.get('date');
  const state: CalendarState = {
    view: parseChoice(params.get('view'), VIEWS) ?? 'month',
    branch: branch.id,
    date: isDateKey(given) ? given : dateKeyOf(new Date(), timezone),
    product: parseId(params.get('product')),
    closed: params.get('closed') === '1',
  };
  const go = (patch: Partial<CalendarState>) => {
    const next = { ...state, ...patch };
    show({
      view: next.view === 'month' ? undefined : next.view,
      branch: next.branch,
      date: next.date,
      product: next.view === 'timeline' ? next.product : undefined,
      closed: next.closed ? '1' : undefined,
    });
  };

  return (
    <Card>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-border px-5 pt-4">
        <Field label="Branch" className="mb-4 w-full sm:w-64">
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
        <div role="tablist" aria-label="Calendar views" className="flex gap-1 overflow-x-auto">
          {VIEWS.map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={state.view === value}
              onClick={() => go({ view: value })}
              className={`-mb-px whitespace-nowrap rounded-t-md border-b-2 px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                state.view === value
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {VIEW_LABELS[value]}
            </button>
          ))}
        </div>
      </div>
      <div role="tabpanel" aria-label={VIEW_LABELS[state.view]}>
        {state.view === 'month' && <MonthView state={state} timezone={timezone} go={go} />}
        {state.view === 'timeline' && <TimelineView state={state} timezone={timezone} go={go} />}
        {state.view === 'blocks' && (
          <BlocksView branch={branch} timezone={timezone} canManage={can('bookings.manage')} />
        )}
      </div>
    </Card>
  );
}

export function Calendar() {
  return (
    <>
      <PageHeader
        title="Calendar"
        description="What is booked at a branch, by month or hour by hour, and time taken out of booking."
      />
      <RequirePermission permission="bookings.read">
        <CalendarView />
      </RequirePermission>
    </>
  );
}
