'use client';

import {
  FEATURES,
  type BillingInterval,
  type BillingOverview,
  type PlanInfo,
} from '@rentflow/types';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  EmptyState,
  RadioGroup,
  cn,
  useToast,
} from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { Check, Package } from 'lucide-react';
import { useState } from 'react';
import { INTERVAL_LABELS, INTERVAL_UNITS } from '@/components/billing/status-badges';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { api } from '@/lib/api';
import { useTimezone } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { DemoPriceNotice, useDemoPrices } from '@/components/demo-price';
import { formatDate, formatLimit, formatMoney, formatPrice } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { useBillingAction } from './use-billing-action';

const INTERVAL_OPTIONS = [
  { value: 'MONTHLY', label: INTERVAL_LABELS.MONTHLY },
  { value: 'ANNUAL', label: INTERVAL_LABELS.ANNUAL },
] as const;

function priceFor(plan: PlanInfo, interval: BillingInterval): string | null {
  return interval === 'ANNUAL' ? plan.annualPrice : plan.monthlyPrice;
}

export function planLimitLines(limits: PlanInfo['limits']): string[] {
  return [
    `Users: ${formatLimit(limits.maxUsers)}`,
    `Branches: ${formatLimit(limits.maxBranches)}`,
    `Storage: ${limits.maxStorageMb === null ? 'Unlimited' : `${limits.maxStorageMb.toLocaleString()} MB`}`,
    `Bookings per month: ${formatLimit(limits.maxBookingsPerMonth)}`,
    `Main categories: ${formatLimit(limits.maxBusinessTypes)}`,
  ];
}

interface PlansSectionProps {
  overview: BillingOverview;
  canManage: boolean;
}

export function PlansSection({ overview, canManage }: PlansSectionProps) {
  const timezone = useTimezone();
  const { toast } = useToast();
  const { subscription } = overview;
  const [interval, setChosenInterval] = useState<BillingInterval>(subscription.interval);
  const [choosing, setChoosing] = useState<PlanInfo | null>(null);
  // While prices are demo prices, a plan priced by agreement can be chosen, free.
  const demoPrices = useDemoPrices();
  const choosingPrice = choosing ? priceFor(choosing, interval) : null;

  const plans = useQuery({
    queryKey: queryKeys.billing.plans,
    queryFn: ({ signal }) => api.billing.plans({ signal }),
    select: (list) => [...list].sort((a, b) => a.sortOrder - b.sortOrder),
  });

  const change = useBillingAction(
    (input: { plan: PlanInfo; interval: BillingInterval }) =>
      api.billing.changePlan({ planId: input.plan.id, interval: input.interval }),
    (next, { plan }) => {
      setChoosing(null);
      // An upgrade is already in effect; a downgrade waits for the period to end.
      if (next.subscription.pendingPlan?.id === plan.id) {
        toast({
          title: 'Plan change scheduled',
          description: `Changes to ${plan.name} on ${formatDate(next.subscription.currentPeriodEnd, timezone)}.`,
        });
      } else {
        toast({ title: 'Plan changed', description: `You are now on ${plan.name}.` });
      }
    },
  );

  function closeDialog() {
    setChoosing(null);
    change.reset();
  }

  return (
    <section
      id="plans"
      aria-labelledby="plans-heading"
      className="flex scroll-mt-24 flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="plans-heading" className="text-base font-semibold">
          Plans
        </h2>
        {canManage && (
          <RadioGroup
            legend="Billing interval"
            layout="segmented"
            options={INTERVAL_OPTIONS}
            value={interval}
            onChange={setChosenInterval}
          />
        )}
      </div>
      <DemoPriceNotice />

      {plans.isPending ? (
        <Card>
          <RowsSkeleton label="Loading plans" />
        </Card>
      ) : plans.isError ? (
        <Card>
          <ErrorState
            subject="the plans"
            error={plans.error}
            onRetry={() => void plans.refetch()}
            retrying={plans.isFetching}
          />
        </Card>
      ) : plans.data.length === 0 ? (
        <Card>
          <EmptyState icon={<Package />} title="No plans are available" />
        </Card>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {plans.data.map((plan) => {
            const current = plan.id === subscription.plan.id;
            const pending = plan.id === subscription.pendingPlan?.id;
            const chosenPrice = priceFor(plan, interval);
            return (
              <li key={plan.id} className="flex">
                <Card
                  className={cn(
                    'flex w-full flex-col',
                    current && 'ring-2 ring-primary',
                    pending && 'ring-2 ring-warning',
                  )}
                >
                  <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <CardTitle>{plan.name}</CardTitle>
                      {current && <Badge variant="info">Current plan</Badge>}
                      {pending && <Badge variant="warning">Scheduled</Badge>}
                    </div>
                    {plan.description && <CardDescription>{plan.description}</CardDescription>}
                  </CardHeader>
                  <CardContent className="flex flex-1 flex-col gap-4 text-sm">
                    {/* The headline repeats the price listed under it, so it is hidden from screen readers. */}
                    <p aria-hidden="true" className="flex items-baseline gap-1">
                      <span className="text-2xl font-bold tracking-tight">
                        {formatPrice(chosenPrice, plan.currency)}
                      </span>
                      {chosenPrice !== null && (
                        <span className="text-muted-foreground">/ {INTERVAL_UNITS[interval]}</span>
                      )}
                    </p>
                    <dl className="flex flex-col gap-1 border-t border-border pt-3">
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-muted-foreground">Monthly</dt>
                        <dd className="font-semibold tabular-nums">
                          {formatPrice(plan.monthlyPrice, plan.currency)}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-muted-foreground">Annual</dt>
                        <dd className="font-semibold tabular-nums">
                          {formatPrice(plan.annualPrice, plan.currency)}
                        </dd>
                      </div>
                    </dl>
                    <div className="flex flex-col gap-1.5">
                      <h3 className="font-medium">Limits</h3>
                      <ul className="flex flex-col gap-1 text-muted-foreground">
                        {planLimitLines(plan.limits).map((line) => (
                          <li key={line} className="flex items-start gap-2">
                            <Check
                              aria-hidden="true"
                              className="mt-0.5 size-4 shrink-0 text-primary"
                            />
                            {line}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <h3 className="font-medium">Features</h3>
                      {plan.features.length === 0 ? (
                        <p className="text-muted-foreground">Core features only</p>
                      ) : (
                        <ul className="flex flex-col gap-1 text-muted-foreground">
                          {plan.features.map((feature) => (
                            <li key={feature} className="flex items-start gap-2">
                              <Check
                                aria-hidden="true"
                                className="mt-0.5 size-4 shrink-0 text-success"
                              />
                              {FEATURES[feature] ?? feature}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    {canManage && !current && (
                      <div className="mt-auto pt-2">
                        {chosenPrice === null && !demoPrices ? (
                          <p className="font-medium">Contact us</p>
                        ) : (
                          <Button
                            variant="outline"
                            className="w-full"
                            aria-label={`Switch to ${plan.name}, ${INTERVAL_LABELS[interval].toLowerCase()} billing`}
                            onClick={() => setChoosing(plan)}
                          >
                            Switch to this plan
                          </Button>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={choosing !== null}
        title={choosing ? `Switch to ${choosing.name}?` : 'Switch plan?'}
        description={
          choosing && (
            <span className="flex flex-col gap-2">
              {choosingPrice === null ? (
                <span>
                  {choosing.name} is priced by agreement. While prices are demo prices you can
                  switch to it now, and nothing is invoiced for it.
                </span>
              ) : (
                <>
                  <span>
                    {choosing.name}, {INTERVAL_LABELS[interval].toLowerCase()} billing:{' '}
                    {formatMoney(choosingPrice, choosing.currency)} per {INTERVAL_UNITS[interval]}.
                  </span>
                  <span>
                    An upgrade applies immediately and issues an invoice. A downgrade applies at the
                    end of the current period, on{' '}
                    {formatDate(subscription.currentPeriodEnd, timezone)}.
                  </span>
                </>
              )}
            </span>
          )
        }
        confirmLabel="Switch plan"
        pending={change.isPending}
        error={change.isError ? errorMessage(change.error) : undefined}
        onCancel={closeDialog}
        onConfirm={() => {
          if (choosing) change.mutate({ plan: choosing, interval });
        }}
      />
    </section>
  );
}
