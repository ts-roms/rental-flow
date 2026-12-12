'use client';

import { Alert, Card, EmptyState, cn } from '@rentflow/ui';
import {
  ArrowLeftRight,
  BookOpenCheck,
  Boxes,
  ChartNoAxesColumn,
  Sparkles,
  UsersRound,
  Wallet,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { dateKeyOf } from '@/components/bookings/time';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { ReportFilterBar } from '@/components/reports/filter-bar';
import {
  filtersFrom,
  periodErrors,
  presetRange,
  queryOf,
  type ReportFilters,
} from '@/components/reports/filters';
import { AnalyticsTab, MoneyTab } from '@/components/reports/insight-tabs';
import {
  BookingsTab,
  CustomersTab,
  InventoryTab,
  MaintenanceTab,
  RentalsTab,
} from '@/components/reports/operations-tabs';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { useAuth, useSession, useTimezone } from '@/lib/auth';
import { parseChoice } from '@/lib/url-state';

const TABS = [
  'bookings',
  'rentals',
  'stock',
  'maintenance',
  'customers',
  'money',
  'analytics',
] as const;
type TabKey = (typeof TABS)[number];

const TAB_LABELS: Record<TabKey, string> = {
  bookings: 'Bookings',
  rentals: 'Rentals',
  stock: 'Stock & usage',
  maintenance: 'Maintenance',
  customers: 'Customers',
  money: 'Money',
  analytics: 'Analytics',
};

const TAB_ICONS: Record<TabKey, LucideIcon> = {
  bookings: BookOpenCheck,
  rentals: ArrowLeftRight,
  stock: Boxes,
  maintenance: Wrench,
  customers: UsersRound,
  money: Wallet,
  analytics: Sparkles,
};

/** The reports this person's roles reach, in the order of the tabs. */
function useOpenTabs(): TabKey[] {
  const { can } = useAuth();
  const allowed: Record<TabKey, boolean> = {
    bookings: can('bookings.read'),
    rentals: can('rentals.read'),
    stock: can('inventory.read'),
    maintenance: can('maintenance.read'),
    customers: can('customers.read') && can('bookings.read'),
    money: can('finance.read'),
    analytics: can('bookings.read') && can('inventory.read'),
  };
  return TABS.filter((tab) => allowed[tab]);
}

/** Shown in place of the analytics when the plan does not include them. */
function AnalyticsNotInPlan() {
  const { can } = useAuth();
  return (
    <Alert variant="info" title="Analytics are included in the Professional plan">
      <p>
        They compare periods and show your best-earning and least used products, and the days and
        hours rentals start most often.
        {can('billing.read') && (
          <>
            {' '}
            <TextLink href="/app/billing">View plans</TextLink>
          </>
        )}
      </p>
    </Alert>
  );
}

function ReportsView() {
  const { params, show } = useUrlView();
  const session = useSession();
  const timezone = useTimezone();
  // Worked out once, so the period does not move if the page stays open past midnight.
  const [today] = useState(() => dateKeyOf(new Date(), timezone));
  const openTabs = useOpenTabs();
  const firstTab = openTabs[0];

  if (!firstTab) {
    return (
      <Card>
        <EmptyState
          icon={<ChartNoAxesColumn />}
          title="No reports to show"
          description="Each report is built from records such as bookings, rentals, or payments, and your role does not include any of them. Ask an owner or administrator if you need access."
        />
      </Card>
    );
  }

  const tab = parseChoice(params.get('tab'), openTabs) ?? firstTab;
  const filters = filtersFrom(params, today);
  const invalid = Object.values(periodErrors(filters.from, filters.to))[0];
  const query = queryOf(filters);
  const fallback = presetRange('month', today);

  function go(next: TabKey, to: ReportFilters) {
    // The default tab and period are left out, so a plain address always means "this month".
    const defaultPeriod = to.from === fallback.from && to.to === fallback.to;
    show({
      tab: next === firstTab ? undefined : next,
      from: defaultPeriod ? undefined : to.from,
      to: defaultPeriod ? undefined : to.to,
      branch: to.branch,
      category: to.category,
      type: to.type,
    });
  }

  return (
    <>
      <Card>
        <ReportFilterBar
          key={`${filters.from}|${filters.to}|${filters.branch ?? ''}|${filters.category ?? ''}|${filters.type ?? ''}`}
          filters={filters}
          today={today}
          onApply={(next) => go(tab, next)}
        />
      </Card>

      <div
        role="tablist"
        aria-label="Reports"
        className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1 shadow-sm"
      >
        {openTabs.map((value) => {
          const Icon = TAB_ICONS[value];
          const selected = tab === value;
          return (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => go(value, filters)}
              className={cn(
                'inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                selected
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <Icon aria-hidden="true" className="size-4" />
              {TAB_LABELS[value]}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" aria-label={TAB_LABELS[tab]} className="flex flex-col gap-6">
        {tab === 'analytics' && !session.features.includes('advanced_reports') ? (
          <AnalyticsNotInPlan />
        ) : invalid ? (
          <Alert variant="danger" title="This period cannot be reported on">
            {invalid}. Choose a start that is not after the end, and at most a year between them.
          </Alert>
        ) : tab === 'bookings' ? (
          <BookingsTab query={query} />
        ) : tab === 'rentals' ? (
          <RentalsTab query={query} />
        ) : tab === 'stock' ? (
          <InventoryTab query={query} />
        ) : tab === 'maintenance' ? (
          <MaintenanceTab query={query} />
        ) : tab === 'customers' ? (
          <CustomersTab query={query} />
        ) : tab === 'money' ? (
          <MoneyTab query={query} />
        ) : (
          <AnalyticsTab query={query} />
        )}
      </div>
    </>
  );
}

export function Reports() {
  return (
    <>
      <PageHeader
        title="Reports"
        description="How bookings, rentals, stock, maintenance, customers, and money did over a period you choose."
      />
      <RequirePermission permission="reports.read">
        <ReportsView />
      </RequirePermission>
    </>
  );
}
