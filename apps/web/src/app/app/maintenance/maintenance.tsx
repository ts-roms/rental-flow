'use client';

import { Alert, StatCard, tabClasses, tabListClasses } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, ClipboardList, Hammer, PackageX, TimerOff, Wallet } from 'lucide-react';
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

  return (
    <>
      <OverviewRow />
      <div role="tablist" aria-label="Maintenance" className={tabListClasses}>
        {TABS.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            // Each tab has its own filters, so they are dropped on the way.
            onClick={() => show({ tab: value === 'work-orders' ? undefined : value })}
            className={tabClasses(tab === value)}
          >
            {TAB_LABELS[value]}
          </button>
        ))}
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
