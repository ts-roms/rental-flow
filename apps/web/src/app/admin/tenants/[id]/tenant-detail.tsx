'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { PlatformTenantDetail } from '@rentflow/types';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Dialog,
  EmptyState,
  Field,
  Spinner,
  Textarea,
  useToast,
} from '@rentflow/ui';
import { suspendTenantSchema } from '@rentflow/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Receipt } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { ADMIN_ROOT } from '@/components/admin-shell/admin-nav-items';
import {
  INTERVAL_LABELS,
  SubscriptionStatusBadge,
  TenantStatusBadge,
} from '@/components/billing/status-badges';
import { UsageMeter } from '@/components/billing/usage-meter';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { Detail, DetailList } from '@/components/detail-list';
import { PageHeader } from '@/components/page-header';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { errorMessage, reportFormError } from '@/lib/errors';
import { formatDate, formatDateTime } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { AdminInvoiceTable } from '../../admin-invoice-table';
import { SubscriptionForm } from './subscription-form';

const PARENTS = [{ href: '/admin/tenants', label: 'Tenants' }];

type QuickAction = 'approve' | 'reactivate' | 'restore';
type Panel = 'suspend' | 'archive' | 'subscription';

const QUICK_SUCCESS: Record<QuickAction, string> = {
  approve: 'Business approved',
  reactivate: 'Business reactivated',
  restore: 'Business restored',
};

const QUICK_FAILURE: Record<QuickAction, string> = {
  approve: 'Could not approve the business',
  reactivate: 'Could not reactivate the business',
  restore: 'Could not restore the business',
};

/** Platform screens show dates in the administrator's own time zone. */
const date = (iso: string | null) => (iso ? formatDate(iso, undefined) : '—');
const dateTime = (iso: string | null) => (iso ? formatDateTime(iso, undefined) : '—');

/** Stores the tenant an action returned and refreshes every list it appears in. */
function useTenantSaved(id: string) {
  const queryClient = useQueryClient();
  return async (tenant: PlatformTenantDetail) => {
    queryClient.setQueryData(queryKeys.platform.tenant(id), tenant);
    await queryClient.invalidateQueries({ queryKey: queryKeys.platform.all });
  };
}

function SuspendForm({ tenant, onDone }: { tenant: PlatformTenantDetail; onDone: () => void }) {
  const { toast } = useToast();
  const saved = useTenantSaved(tenant.id);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(suspendTenantSchema), defaultValues: { reason: '' } });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const next = await api.platform.tenants.suspend(tenant.id, values);
      toast({ title: 'Business suspended', description: tenant.name });
      onDone();
      await saved(next);
    } catch (error) {
      reportFormError(error, setError, { fields: ['reason'] });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <Field
        label="Reason"
        hint="Kept on record with the suspension."
        error={errors.reason?.message}
      >
        {(control) => <Textarea rows={3} maxLength={300} {...control} {...register('reason')} />}
      </Field>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <SubmitButton pending={isSubmitting} variant="destructive">
          Suspend business
        </SubmitButton>
      </div>
    </form>
  );
}

function TenantView({ tenant }: { tenant: PlatformTenantDetail }) {
  const { toast } = useToast();
  const saved = useTenantSaved(tenant.id);
  const [panel, setPanel] = useState<Panel | null>(null);
  const { subscription, limits, usage } = tenant;

  const quick = useMutation({
    mutationFn: (action: QuickAction) => api.platform.tenants[action](tenant.id),
    onSuccess: async (next, action) => {
      toast({ title: QUICK_SUCCESS[action], description: tenant.name });
      await saved(next);
    },
    onError: (error, action) =>
      toast({ variant: 'error', title: QUICK_FAILURE[action], description: errorMessage(error) }),
  });

  const archive = useMutation({
    mutationFn: () => api.platform.tenants.archive(tenant.id),
    onSuccess: async (next) => {
      setPanel(null);
      toast({ title: 'Business archived', description: tenant.name });
      await saved(next);
    },
  });

  function closePanel() {
    setPanel(null);
    archive.reset();
  }

  return (
    <>
      <PageHeader
        root={ADMIN_ROOT}
        parents={PARENTS}
        title={tenant.name}
        badge={<TenantStatusBadge status={tenant.status} />}
        actions={
          <div className="flex flex-wrap gap-2">
            {tenant.status === 'PENDING' && (
              <Button disabled={quick.isPending} onClick={() => quick.mutate('approve')}>
                {quick.isPending && <Spinner />}
                Approve
              </Button>
            )}
            {tenant.status === 'ACTIVE' && (
              <Button variant="outline" onClick={() => setPanel('suspend')}>
                Suspend
              </Button>
            )}
            {tenant.status === 'SUSPENDED' && (
              <Button disabled={quick.isPending} onClick={() => quick.mutate('reactivate')}>
                {quick.isPending && <Spinner />}
                Reactivate
              </Button>
            )}
            {tenant.status === 'ARCHIVED' && (
              <Button disabled={quick.isPending} onClick={() => quick.mutate('restore')}>
                {quick.isPending && <Spinner />}
                Restore
              </Button>
            )}
            {tenant.status !== 'ARCHIVED' && (
              <Button
                variant="outline"
                className="text-destructive"
                onClick={() => setPanel('archive')}
              >
                Archive
              </Button>
            )}
          </div>
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent>
            <DetailList>
              <Detail label="Public address">/{tenant.slug}</Detail>
              <Detail label="Currency">{tenant.currency}</Detail>
              <Detail label="Time zone">{tenant.timezone}</Detail>
              <Detail label="Members">{tenant.members}</Detail>
              <Detail label="Created">{dateTime(tenant.createdAt)}</Detail>
              <Detail label="Approved">{dateTime(tenant.approvedAt)}</Detail>
              {tenant.suspendedAt && (
                <Detail label="Suspended">{dateTime(tenant.suspendedAt)}</Detail>
              )}
              {tenant.suspensionReason && (
                <Detail label="Suspension reason">{tenant.suspensionReason}</Detail>
              )}
              {tenant.archivedAt && <Detail label="Archived">{dateTime(tenant.archivedAt)}</Detail>}
            </DetailList>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Owners</CardTitle>
            <CardDescription>The people who control this business.</CardDescription>
          </CardHeader>
          <CardContent>
            {tenant.owners.length === 0 ? (
              <p className="text-sm text-muted-foreground">This business has no owner.</p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {tenant.owners.map((owner) => (
                  <li key={owner.email} className="flex flex-col py-2.5">
                    <span className="font-medium">{owner.name}</span>
                    <span className="break-all text-muted-foreground">{owner.email}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <CardTitle>Subscription</CardTitle>
              {subscription && <SubscriptionStatusBadge status={subscription.status} />}
            </div>
            {tenant.status !== 'ARCHIVED' && (
              <Button variant="outline" size="sm" onClick={() => setPanel('subscription')}>
                Change subscription
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {subscription ? (
              <DetailList>
                <Detail label="Plan">{subscription.plan.name}</Detail>
                <Detail label="Billing">{INTERVAL_LABELS[subscription.interval]}</Detail>
                <Detail label="Current period">
                  {date(subscription.currentPeriodStart)} – {date(subscription.currentPeriodEnd)}
                </Detail>
                {subscription.trialEndsAt && (
                  <Detail label="Trial ends">{dateTime(subscription.trialEndsAt)}</Detail>
                )}
                {subscription.cancelAtPeriodEnd && (
                  <Detail label="Renewal">Cancelled; ends with the current period</Detail>
                )}
                {subscription.pendingPlan && (
                  <Detail label="Pending change">
                    {subscription.pendingPlan.name}
                    {subscription.pendingInterval &&
                      `, ${INTERVAL_LABELS[subscription.pendingInterval].toLowerCase()}`}{' '}
                    on {date(subscription.currentPeriodEnd)}
                  </Detail>
                )}
                <Detail label="Extra users">{subscription.extras.users.toLocaleString()}</Detail>
                <Detail label="Extra branches">
                  {subscription.extras.branches.toLocaleString()}
                </Detail>
                <Detail label="Extra storage">
                  {subscription.extras.storageMb.toLocaleString()} MB
                </Detail>
              </DetailList>
            ) : (
              <p className="text-sm text-muted-foreground">This business has no subscription.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Usage</CardTitle>
            <CardDescription>
              Against the plan's limits plus extras. Pending invitations count as users.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            {limits ? (
              <>
                <UsageMeter label="Users" used={usage.users} limit={limits.maxUsers} />
                <UsageMeter label="Branches" used={usage.branches} limit={limits.maxBranches} />
              </>
            ) : (
              <DetailList>
                <Detail label="Users">{usage.users.toLocaleString()}</Detail>
                <Detail label="Branches">{usage.branches.toLocaleString()}</Detail>
              </DetailList>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Invoices</CardTitle>
          <CardDescription>The ten most recent invoices for this business.</CardDescription>
        </CardHeader>
        {tenant.invoices.length === 0 ? (
          <EmptyState icon={<Receipt />} title="No invoices yet" />
        ) : (
          <AdminInvoiceTable invoices={tenant.invoices} />
        )}
      </Card>

      <Dialog
        open={panel === 'suspend'}
        onClose={closePanel}
        title="Suspend this business?"
        description={`Everyone at ${tenant.name} loses access until the business is reactivated.`}
      >
        {panel === 'suspend' && <SuspendForm tenant={tenant} onDone={closePanel} />}
      </Dialog>

      <Dialog
        open={panel === 'subscription'}
        onClose={closePanel}
        size="lg"
        title="Change subscription"
        description={`Sets the plan and allowances for ${tenant.name} directly.`}
      >
        {panel === 'subscription' && <SubscriptionForm tenant={tenant} onDone={closePanel} />}
      </Dialog>

      <ConfirmDialog
        open={panel === 'archive'}
        destructive
        title="Archive this business?"
        description={`${tenant.name} will be locked out and nobody will be able to sign in to it. Its data is kept, and an administrator can restore it later.`}
        confirmLabel="Archive business"
        pending={archive.isPending}
        error={archive.isError ? errorMessage(archive.error) : undefined}
        onCancel={closePanel}
        onConfirm={() => archive.mutate()}
      />
    </>
  );
}

export function TenantDetail({ id }: { id: string }) {
  const tenant = useQuery({
    queryKey: queryKeys.platform.tenant(id),
    queryFn: ({ signal }) => api.platform.tenants.get(id, { signal }),
  });

  // Data from an earlier load stays on screen if a background refresh fails.
  if (tenant.data) return <TenantView tenant={tenant.data} />;

  return (
    <>
      <PageHeader root={ADMIN_ROOT} parents={PARENTS} title="Tenant" />
      <Card>
        {tenant.isPending ? (
          <RowsSkeleton label="Loading the tenant" rows={8} />
        ) : (
          <ErrorState
            subject="this tenant"
            error={tenant.error}
            onRetry={() => void tenant.refetch()}
            retrying={tenant.isFetching}
          />
        )}
      </Card>
    </>
  );
}
