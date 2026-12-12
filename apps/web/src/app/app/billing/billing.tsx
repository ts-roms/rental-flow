'use client';

import { Card, CardDescription, CardHeader, CardTitle, EmptyState } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { Receipt } from 'lucide-react';
import { InvoiceTable } from '@/components/billing/invoice-table';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { api } from '@/lib/api';
import { useAuth, useTimezone } from '@/lib/auth';
import { LicenceUsage } from './licence-usage';
import { queryKeys } from '@/lib/query-keys';
import { CurrentPlanCard } from './current-plan-card';
import { ExtraCategoriesCard } from './extra-categories-card';
import { PlansSection } from './plans-section';
import { UsageCard } from './usage-card';

function Subscription({ canManage }: { canManage: boolean }) {
  const overview = useQuery({
    queryKey: queryKeys.billing.overview,
    queryFn: ({ signal }) => api.billing.overview({ signal }),
  });

  if (overview.isPending) {
    return (
      <Card>
        <RowsSkeleton label="Loading the subscription" rows={6} />
      </Card>
    );
  }
  if (overview.isError) {
    return (
      <Card>
        <ErrorState
          subject="the subscription"
          error={overview.error}
          onRetry={() => void overview.refetch()}
          retrying={overview.isFetching}
        />
      </Card>
    );
  }

  return (
    <>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <CurrentPlanCard overview={overview.data} canManage={canManage} />
        <UsageCard overview={overview.data} />
      </div>
      <ExtraCategoriesCard overview={overview.data} canManage={canManage} />
      <PlansSection overview={overview.data} canManage={canManage} />
    </>
  );
}

function InvoicesCard() {
  const timezone = useTimezone();
  const invoices = useQuery({
    queryKey: queryKeys.billing.invoices,
    queryFn: ({ signal }) => api.billing.invoices({ signal }),
  });

  return (
    <Card>
      <CardHeader className="flex flex-row items-start gap-3 space-y-0">
        <span
          aria-hidden="true"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-success/15 text-success"
        >
          <Receipt className="size-5" />
        </span>
        <div className="flex flex-col gap-0.5">
          <CardTitle>Invoices</CardTitle>
          <CardDescription>What RentFlow has billed this business.</CardDescription>
        </div>
      </CardHeader>
      {invoices.isPending ? (
        <RowsSkeleton label="Loading invoices" rows={3} />
      ) : invoices.isError ? (
        <ErrorState
          subject="the invoices"
          error={invoices.error}
          onRetry={() => void invoices.refetch()}
          retrying={invoices.isFetching}
        />
      ) : invoices.data.length === 0 ? (
        <EmptyState
          icon={<Receipt />}
          title="No invoices yet"
          description="Invoices appear here when your subscription is billed."
        />
      ) : (
        <InvoiceTable invoices={invoices.data} timezone={timezone} showIssued />
      )}
      <p className="border-t border-border px-5 py-4 text-sm text-muted-foreground">
        Online payment is not available yet. Pay by bank transfer and your payment will be recorded
        by RentFlow.
      </p>
    </Card>
  );
}

export function Billing() {
  const { can, session } = useAuth();
  // A self-hosted installation has no subscription to bill.
  if (session?.deployment.mode === 'onprem') return <LicenceUsage />;
  return (
    <>
      <PageHeader title="Billing" description="Your RentFlow subscription, usage, and invoices." />
      <RequirePermission permission="billing.read">
        <Subscription canManage={can('billing.manage')} />
        <InvoicesCard />
      </RequirePermission>
    </>
  );
}
