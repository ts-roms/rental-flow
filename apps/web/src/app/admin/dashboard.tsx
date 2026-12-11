'use client';

import type { BillingCycleResult, SubscriptionStatus, TenantStatus } from '@rentflow/types';
import {
  Alert,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  EmptyState,
  Skeleton,
  StatCard,
  useToast,
} from '@rentflow/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, FileClock, FileWarning, Play, Repeat } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ADMIN_ROOT } from '@/components/admin-shell/admin-nav-items';
import { SUBSCRIPTION_STATUS, TENANT_STATUS } from '@/components/billing/status-badges';
import { ErrorState } from '@/components/data-state';
import { PageHeader } from '@/components/page-header';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { TenantsTable } from './tenants-table';

const TENANT_ORDER: readonly TenantStatus[] = ['ACTIVE', 'PENDING', 'SUSPENDED', 'ARCHIVED'];
const SUBSCRIPTION_ORDER: readonly SubscriptionStatus[] = [
  'TRIALING',
  'ACTIVE',
  'PAST_DUE',
  'CANCELLED',
  'EXPIRED',
];

const CYCLE_LABELS: Record<keyof BillingCycleResult, string> = {
  invoicesIssued: 'invoices issued',
  renewed: 'renewed',
  cancelled: 'cancelled',
  markedPastDue: 'marked past due',
  expired: 'expired',
  trialsEnded: 'trials ended unpaid',
  trialsArchived: 'unpaid trials archived',
  trialsPurged: 'unpaid trials removed',
};

function cycleSummary(result: BillingCycleResult): string {
  return (Object.keys(CYCLE_LABELS) as (keyof BillingCycleResult)[])
    .map((key) => `${result[key]} ${CYCLE_LABELS[key]}`)
    .join(', ');
}

function StatGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold">{title}</h2>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">{children}</div>
    </section>
  );
}

function count(value: number | undefined): string {
  return (value ?? 0).toLocaleString();
}

export function Dashboard() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [confirming, setConfirming] = useState(false);

  const dashboard = useQuery({
    queryKey: queryKeys.platform.dashboard,
    queryFn: ({ signal }) => api.platform.dashboard({ signal }),
  });

  const runCycle = useMutation({
    mutationFn: () => api.platform.runBillingCycle(),
    onSuccess: async (result) => {
      setConfirming(false);
      toast({ title: 'Billing cycle finished', description: cycleSummary(result) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.platform.all });
    },
  });

  function closeDialog() {
    setConfirming(false);
    runCycle.reset();
  }

  const data = dashboard.data;

  return (
    <>
      <PageHeader
        breadcrumb={false}
        root={ADMIN_ROOT}
        title="Platform dashboard"
        description="Businesses, subscriptions, and billing across RentFlow."
        actions={
          <Button variant="outline" onClick={() => setConfirming(true)}>
            <Play aria-hidden="true" />
            Run billing cycle now
          </Button>
        }
      />

      {runCycle.isSuccess && (
        <Alert variant="success" title="Billing cycle finished">
          {cycleSummary(runCycle.data)}.
        </Alert>
      )}

      {dashboard.isPending ? (
        <div
          role="status"
          aria-label="Loading the dashboard"
          className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5"
        >
          {Array.from({ length: 10 }, (_, index) => (
            <Skeleton key={index} className="h-24 w-full" />
          ))}
        </div>
      ) : dashboard.isError || !data ? (
        <Card>
          <ErrorState
            subject="the dashboard"
            error={dashboard.error}
            onRetry={() => void dashboard.refetch()}
            retrying={dashboard.isFetching}
          />
        </Card>
      ) : (
        <>
          <StatGroup title="Tenants">
            {TENANT_ORDER.map((status) => (
              <StatCard
                key={status}
                label={TENANT_STATUS[status].label}
                value={count(data.tenants[status])}
              />
            ))}
          </StatGroup>

          <StatGroup title="Subscriptions">
            {SUBSCRIPTION_ORDER.map((status) => (
              <StatCard
                key={status}
                label={SUBSCRIPTION_STATUS[status].label}
                value={count(data.subscriptions[status])}
              />
            ))}
          </StatGroup>

          <StatGroup title="Billing">
            <StatCard
              label="Monthly recurring revenue"
              icon={<Repeat />}
              tone="success"
              value={formatMoney(data.monthlyRecurringRevenue, data.currency)}
              className="col-span-2 md:col-span-1 xl:col-span-2"
            />
            <StatCard
              label="Open invoices"
              icon={<FileClock />}
              value={count(data.openInvoices.count)}
              detail={formatMoney(data.openInvoices.total, data.currency)}
            />
            <StatCard
              label="Overdue invoices"
              icon={<FileWarning />}
              tone="danger"
              value={count(data.overdueInvoices.count)}
              detail={formatMoney(data.overdueInvoices.total, data.currency)}
            />
          </StatGroup>

          <Card>
            <CardHeader>
              <CardTitle>Recent tenants</CardTitle>
              <CardDescription>The businesses registered most recently.</CardDescription>
            </CardHeader>
            {data.recentTenants.length === 0 ? (
              <EmptyState
                icon={<Building2 />}
                title="No tenants yet"
                description="Businesses appear here when they register."
              />
            ) : (
              <TenantsTable tenants={data.recentTenants} />
            )}
          </Card>
        </>
      )}

      <ConfirmDialog
        open={confirming}
        title="Run the billing cycle now?"
        description="Renewals are invoiced, unpaid invoices past their due date are marked, and subscriptions past the grace period expire. This normally runs on a schedule."
        confirmLabel="Run billing cycle"
        pending={runCycle.isPending}
        error={runCycle.isError ? errorMessage(runCycle.error) : undefined}
        onCancel={closeDialog}
        onConfirm={() => runCycle.mutate()}
      />
    </>
  );
}
