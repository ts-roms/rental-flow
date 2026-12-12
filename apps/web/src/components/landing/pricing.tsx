'use client';

import { FEATURES, type PlanInfo } from '@rentflow/types';
import { Alert, Button, cn, RadioGroup, Skeleton } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { DemoPriceBadge, DemoPriceNotice, useDemoPrices } from '@/components/demo-price';
import { formatLimit, formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

type Interval = 'monthly' | 'annual';
const INTERVALS: readonly { value: Interval; label: string }[] = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'annual', label: 'Annual' },
];

function storage(megabytes: number | null): string {
  if (megabytes === null) return 'Unlimited storage';
  return megabytes >= 1024
    ? `${(megabytes / 1024).toLocaleString()} GB storage`
    : `${megabytes.toLocaleString()} MB storage`;
}

/** What a plan includes, in the words of the plan record itself. */
function includedIn(plan: PlanInfo): string[] {
  const { limits } = plan;
  return [
    `${formatLimit(limits.maxUsers)} ${limits.maxUsers === 1 ? 'user' : 'users'}`,
    `${formatLimit(limits.maxBranches)} ${limits.maxBranches === 1 ? 'branch' : 'branches'}`,
    `${formatLimit(limits.maxBookingsPerMonth)} bookings a month`,
    `${formatLimit(limits.maxBusinessTypes)} ${limits.maxBusinessTypes === 1 ? 'main category' : 'main categories'}`,
    storage(limits.maxStorageMb),
    ...plan.features.map((feature) => FEATURES[feature]),
  ];
}

function PlanCard({
  plan,
  interval,
  featured,
}: {
  plan: PlanInfo;
  interval: Interval;
  featured: boolean;
}) {
  const price = interval === 'annual' ? plan.annualPrice : plan.monthlyPrice;
  const demo = useDemoPrices();
  // A plan priced by agreement has no trial to start from this page.
  const trial = plan.trialDays > 0 && plan.monthlyPrice !== null;
  return (
    <li
      className={cn(
        'flex flex-col gap-5 rounded-2xl border bg-card p-6 text-card-foreground shadow-card',
        featured ? 'border-primary ring-1 ring-primary' : 'border-border',
      )}
    >
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-lg font-semibold">{plan.name}</h3>
          {featured && (
            <span className="shrink-0 whitespace-nowrap rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
              Most complete
            </span>
          )}
        </div>
        <p className="min-h-10 text-sm text-muted-foreground">{plan.description}</p>
      </div>
      <p className="flex flex-wrap items-baseline gap-x-1.5 gap-y-2">
        {price === null ? (
          <span className="text-3xl font-bold tracking-tight">Custom pricing</span>
        ) : (
          <>
            <span className="text-3xl font-bold tracking-tight tabular-nums">
              {formatMoney(price, plan.currency)}
            </span>
            <span className="text-sm text-muted-foreground">
              {interval === 'annual' ? 'a year' : 'a month'}
            </span>
            {demo && (
              <span className="basis-full">
                <DemoPriceBadge />
              </span>
            )}
          </>
        )}
      </p>
      <ul className="flex flex-1 flex-col gap-2 text-sm">
        {includedIn(plan).map((line) => (
          <li key={line} className="flex items-start gap-2">
            <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
            {line}
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-2">
        <Button asChild variant={featured ? 'primary' : 'outline'} size="lg">
          <Link href="/register">
            {trial ? 'Start free trial' : 'Create an account'}
            <span className="sr-only">, {plan.name} plan</span>
          </Link>
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          {trial
            ? `${plan.trialDays}-day free trial. Choose or change your plan inside the app.`
            : plan.monthlyPrice === null
              ? 'The price is agreed with you. Plans are chosen inside the app.'
              : 'Choose or change your plan inside the app.'}
        </p>
      </div>
    </li>
  );
}

/** The plans on offer, read from the platform's own plan records. */
export function Pricing() {
  const [interval, setInterval] = useState<Interval>('monthly');
  const plans = useQuery({
    queryKey: queryKeys.publicPlans,
    queryFn: ({ signal }) => api.publicPlans({ signal }),
    staleTime: 5 * 60_000,
  });

  if (plans.isPending) {
    return (
      <div role="status" aria-label="Loading plans" className="grid gap-5 md:grid-cols-3">
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} className="h-96 rounded-2xl" />
        ))}
      </div>
    );
  }
  if (plans.isError) {
    return (
      <Alert variant="warning" title="Plans could not be loaded">
        <span className="flex flex-wrap items-center gap-3">
          The prices are read live and the service did not answer.
          <Button variant="outline" size="sm" onClick={() => void plans.refetch()}>
            Try again
          </Button>
        </span>
      </Alert>
    );
  }
  if (plans.data.length === 0) {
    return (
      <Alert title="No plans are on offer right now">
        You can still create an account; a plan is chosen inside the app.
      </Alert>
    );
  }

  const hasAnnual = plans.data.some((plan) => plan.annualPrice !== null);
  // The plan with the most included features is the one marked out.
  const featured = plans.data.reduce((best, plan) =>
    plan.monthlyPrice !== null && plan.features.length > best.features.length ? plan : best,
  );
  return (
    <div className="flex flex-col items-center gap-8">
      {hasAnnual && (
        <RadioGroup
          legend="Billing period"
          layout="segmented"
          options={INTERVALS}
          value={interval}
          onChange={setInterval}
        />
      )}
      <DemoPriceNotice className="w-full text-center" />
      <ul
        className={cn(
          'grid w-full gap-5 md:grid-cols-2',
          plans.data.length >= 4 ? 'xl:grid-cols-4' : 'lg:grid-cols-3',
        )}
      >
        {plans.data.map((plan) => (
          <PlanCard
            key={plan.id}
            plan={plan}
            interval={interval}
            featured={plan.id === featured.id && featured.monthlyPrice !== null}
          />
        ))}
      </ul>
    </div>
  );
}
