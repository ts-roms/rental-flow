'use client';

import { Alert, StatCard, cn } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarClock,
  CalendarSync,
  ClipboardList,
  Hammer,
  PackageX,
  TimerOff,
  Wallet,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { api } from '@/lib/api';
import { RequireFeature } from '@/components/plan-feature';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice } from '@/lib/url-state';
import { RequestsTab } from './requests-tab';
import { SchedulesTab } from './schedules-tab';
import { WorkOrdersTab } from './work-orders-tab';

const TABS = ['work-orders', 'requests', 'schedules'] as const;
type Tab = (typeof TABS)[number];
const TAB_LABELS: Record<Tab, string> = {
  'work-orders': 'Work orders',
  requests: 'Requests',
  schedules: 'Schedules',
};

const TAB_ICONS: Record<Tab, LucideIcon> = {
  'work-orders': Wrench,
  requests: ClipboardList,
  schedules: CalendarSync,
};

function OverviewRow() {
  const overview = useQuery({
    queryKey: queryKeys.maintenance.overview,
    queryFn: ({ signal }) => api.maintenance.overview({ signal }),
  });
  if (overview.isError && !overview.data) {
    return (
      <Alert variant="danger" title="We could not load the maintenance figures">
        {errorMessage(overview.error)}
      </Alert>
    );
  }
  const data = overview.data;
  const count = (value: number | undefined) => (value === undefined ? '…' : value.toLocaleString());
  return (
    <div
      aria-busy={overview.isPending}
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6"
    >
      <StatCard label="Open requests" icon={<ClipboardList />} value={count(data?.openRequests)} />
      <StatCard
        label="Scheduled work"
        icon={<CalendarClock />}
        tone="accent"
        value={count(data?.scheduled)}
      />
      <StatCard
        label="In progress"
        icon={<Hammer />}
        tone="warning"
        value={count(data?.inProgress)}
      />
      <StatCard
        label="Overdue"
        icon={<TimerOff />}
        tone="danger"
        value={count(data?.overdue)}
        detail="Past the planned end, not finished"
      />
      <StatCard
        label="Units out of service"
        icon={<PackageX />}
        tone="neutral"
        value={count(data?.unitsOutOfService)}
      />
      <StatCard
        label="Cost this month"
        icon={<Wallet />}
        tone="neutral"
        value={data ? formatMoney(data.costThisMonth, data.currency) : '…'}
        detail="Work completed this month"
      />
    </div>
  );
}

function MaintenanceView() {
  const { can } = useAuth();
  const { params, show } = useUrlView();
  const canManage = can('maintenance.manage');
  const tab = parseChoice(params.get('tab'), TABS) ?? 'work-orders';
  // Shares the cache with the figures above, so the tabs cost no extra request.
  const overview = useQuery({
    queryKey: queryKeys.maintenance.overview,
    queryFn: ({ signal }) => api.maintenance.overview({ signal }),
  });
  const tabCounts: Record<Tab, number | undefined> = {
    'work-orders': overview.data ? overview.data.scheduled + overview.data.inProgress : undefined,
    requests: overview.data?.openRequests,
    schedules: undefined,
  };

  return (
    <>
      <OverviewRow />
      <div
        role="tablist"
        aria-label="Maintenance"
        className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1 shadow-sm"
      >
        {TABS.map((value) => {
          const Icon = TAB_ICONS[value];
          const selected = tab === value;
          const open = tabCounts[value];
          return (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={selected}
              // Each tab has its own filters, so they are dropped on the way.
              onClick={() => show({ tab: value === 'work-orders' ? undefined : value })}
              className={cn(
                'inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                selected
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <Icon aria-hidden="true" className="size-4" />
              {TAB_LABELS[value]}
              {open !== undefined && open > 0 && (
                <span
                  className={cn(
                    'rounded-full px-1.5 py-px text-xs tabular-nums',
                    selected ? 'bg-primary-foreground/20' : 'bg-muted',
                  )}
                >
                  <span className="sr-only">, </span>
                  {open.toLocaleString()}
                  <span className="sr-only"> open</span>
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" aria-label={TAB_LABELS[tab]} className="flex flex-col gap-6">
        {!canManage && (
          <Alert variant="info">You can view maintenance but not plan or change it.</Alert>
        )}
        {tab === 'work-orders' ? (
          <WorkOrdersTab canManage={canManage} />
        ) : tab === 'requests' ? (
          <RequestsTab canManage={canManage} />
        ) : (
          <SchedulesTab canManage={canManage} />
        )}
      </div>
    </>
  );
}

export function Maintenance() {
  return (
    <>
      <PageHeader
        title="Maintenance"
        description="Problems reported with units, the work planned to fix and look after them, and what it costs."
      />
      <RequirePermission permission="maintenance.read">
        <RequireFeature feature="maintenance">
          <MaintenanceView />
        </RequireFeature>
      </RequirePermission>
    </>
  );
}
