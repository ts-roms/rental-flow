'use client';

import {
  USABLE_SUBSCRIPTION_STATUSES,
  type BillingOverview,
  type SubscriptionInfo,
} from '@rentflow/types';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Spinner,
  useToast,
} from '@rentflow/ui';
import { CalendarClock, Gem } from 'lucide-react';
import { useState } from 'react';
import {
  INTERVAL_LABELS,
  INTERVAL_UNITS,
  SubscriptionStatusBadge,
} from '@/components/billing/status-badges';
import { Detail, DetailList } from '@/components/detail-list';
import { api } from '@/lib/api';
import { useTimezone } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { formatDate, formatMoney, formatPrice } from '@/lib/format';
import { useBillingAction } from './use-billing-action';

/** What happens at the end of the current period, and when. */
function periodEnd(
  subscription: SubscriptionInfo,
  timezone: string | undefined,
): { label: string; date: string } {
  if (subscription.status === 'TRIALING') {
    return {
      label: 'Trial ends on',
      date: formatDate(subscription.trialEndsAt ?? subscription.currentPeriodEnd, timezone),
    };
  }
  const date = formatDate(subscription.currentPeriodEnd, timezone);
  if (!USABLE_SUBSCRIPTION_STATUSES.includes(subscription.status))
    return { label: 'Ended on', date };
  if (subscription.cancelAtPeriodEnd) return { label: 'Ends on', date };
  return { label: 'Renews on', date };
}

interface CurrentPlanCardProps {
  overview: BillingOverview;
  canManage: boolean;
}

export function CurrentPlanCard({ overview, canManage }: CurrentPlanCardProps) {
  const timezone = useTimezone();
  const { toast } = useToast();
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const { subscription } = overview;
  const { plan } = subscription;
  const price = subscription.interval === 'ANNUAL' ? plan.annualPrice : plan.monthlyPrice;
  const end = periodEnd(subscription, timezone);
  const usable = USABLE_SUBSCRIPTION_STATUSES.includes(subscription.status);

  const failed = (title: string) => (error: unknown) =>
    toast({ variant: 'error', title, description: errorMessage(error) });

  const keepPlan = useBillingAction(
    () => api.billing.cancelPendingChange(),
    () => toast({ title: 'Plan change cancelled', description: `You stay on ${plan.name}.` }),
  );
  const resume = useBillingAction(
    () => api.billing.resume(),
    () => toast({ title: 'Subscription resumed' }),
  );
  const cancel = useBillingAction(
    () => api.billing.cancel(),
    (next) => {
      setConfirmingCancel(false);
      toast({
        title: 'Subscription cancelled',
        description: `You can keep working until ${formatDate(next.subscription.currentPeriodEnd, timezone)}.`,
      });
    },
  );

  function closeCancel() {
    setConfirmingCancel(false);
    cancel.reset();
  }

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"
          >
            <Gem className="size-5" />
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Current plan</CardTitle>
            <SubscriptionStatusBadge status={subscription.status} />
          </div>
        </div>
        {canManage && usable && !subscription.cancelAtPeriodEnd && (
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => setConfirmingCancel(true)}
          >
            Cancel subscription
          </Button>
        )}
        {canManage && subscription.cancelAtPeriodEnd && (
          <Button
            variant="outline"
            size="sm"
            disabled={resume.isPending}
            onClick={() => resume.mutate(undefined, { onError: failed('Could not resume') })}
          >
            {resume.isPending && <Spinner />}
            Resume subscription
          </Button>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {/* The headline repeats the plan and price listed below, so it is hidden from screen readers. */}
        <div
          aria-hidden="true"
          className="flex flex-wrap items-end justify-between gap-4 rounded-xl bg-gradient-to-br from-primary/10 via-primary/5 to-transparent p-4"
        >
          <div className="flex flex-col">
            <span className="text-2xl font-bold tracking-tight">{plan.name}</span>
            <span className="text-sm text-muted-foreground">
              {price === null
                ? formatPrice(price, plan.currency)
                : `${formatMoney(price, plan.currency)} per ${INTERVAL_UNITS[subscription.interval]}`}
            </span>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1 text-sm font-medium shadow-sm">
            <CalendarClock className="size-4 text-muted-foreground" />
            {end.label} {end.date}
          </span>
        </div>
        <DetailList>
          <Detail label="Plan">{plan.name}</Detail>
          <Detail label="Billing">{INTERVAL_LABELS[subscription.interval]}</Detail>
          <Detail label="Price">
            {price === null
              ? formatPrice(price, plan.currency)
              : `${formatMoney(price, plan.currency)} per ${INTERVAL_UNITS[subscription.interval]}`}
          </Detail>
          <Detail label={end.label}>{end.date}</Detail>
          {overview.outstandingBalance !== '0.00' && (
            <Detail label="Outstanding balance">
              {formatMoney(overview.outstandingBalance, overview.currency)}
            </Detail>
          )}
        </DetailList>

        {subscription.cancelAtPeriodEnd && usable && (
          <Alert variant="warning">
            The subscription is cancelled and will not renew. It ends on {end.date}.
          </Alert>
        )}

        {subscription.pendingPlan && (
          <Alert variant="info">
            <p>
              Changes to {subscription.pendingPlan.name}
              {subscription.pendingInterval &&
                ` (${INTERVAL_LABELS[subscription.pendingInterval].toLowerCase()} billing)`}{' '}
              on {formatDate(subscription.currentPeriodEnd, timezone)}.
            </p>
            {canManage && (
              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                disabled={keepPlan.isPending}
                onClick={() =>
                  keepPlan.mutate(undefined, { onError: failed('Could not keep the current plan') })
                }
              >
                {keepPlan.isPending && <Spinner />}
                Keep current plan
              </Button>
            )}
          </Alert>
        )}
      </CardContent>

      <ConfirmDialog
        open={confirmingCancel}
        destructive
        title="Cancel the subscription?"
        description={`The subscription will not renew. Your business keeps working until ${formatDate(subscription.currentPeriodEnd, timezone)}, and you can resume before then.`}
        confirmLabel="Cancel subscription"
        cancelLabel="Keep subscription"
        pending={cancel.isPending}
        error={cancel.isError ? errorMessage(cancel.error) : undefined}
        onCancel={closeCancel}
        onConfirm={() => cancel.mutate()}
      />
    </Card>
  );
}
