'use client';

import { FEATURES, type BillingOverview, type PlanInfo } from '@rentflow/types';
import { useQuery } from '@tanstack/react-query';
import { Rocket } from 'lucide-react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';

export const BILLING_HREF = '/app/billing';

/** The cheapest plan above the current one that a business can switch to by itself. */
function nextPlanOf(overview: BillingOverview, plans: readonly PlanInfo[]): PlanInfo | null {
  const { subscription } = overview;
  if (subscription.status !== 'ACTIVE' && subscription.status !== 'TRIALING') return null;
  if (subscription.cancelAtPeriodEnd || subscription.pendingPlan) return null;
  const current = subscription.plan;
  return (
    plans
      .filter(
        (plan) =>
          plan.isPublic &&
          plan.isActive &&
          plan.monthlyPrice !== null &&
          plan.sortOrder > current.sortOrder,
      )
      .sort((a, b) => a.sortOrder - b.sortOrder)[0] ?? null
  );
}

/**
 * Invites the people who manage billing to the next plan up. It names the plan
 * and what it adds from the plan list itself, and is not drawn when the business
 * is already on the highest plan it can choose on its own.
 */
export function UpgradeCard() {
  const { can } = useAuth();
  const allowed = can('billing.read') && can('billing.manage');
  const overview = useQuery({
    queryKey: queryKeys.billing.overview,
    queryFn: ({ signal }) => api.billing.overview({ signal }),
    enabled: allowed,
    staleTime: 5 * 60_000,
  });
  const plans = useQuery({
    queryKey: queryKeys.billing.plans,
    queryFn: ({ signal }) => api.billing.plans({ signal }),
    enabled: allowed,
    staleTime: 5 * 60_000,
  });
  if (!overview.data || !plans.data) return null;
  const next = nextPlanOf(overview.data, plans.data);
  if (!next) return null;

  const has = new Set(overview.data.subscription.plan.features);
  const added = next.features.filter((feature) => !has.has(feature)).map((key) => FEATURES[key]);

  return (
    <section
      aria-label="Upgrade your plan"
      className="flex flex-col items-center gap-2 rounded-2xl border border-sidebar-border bg-sidebar-accent/60 px-4 py-4 text-center"
    >
      <span
        aria-hidden="true"
        className="flex size-10 items-center justify-center rounded-xl bg-white/10 text-sidebar-foreground"
      >
        <Rocket className="size-5" />
      </span>
      <h2 className="text-sm font-semibold leading-snug">Upgrade to the {next.name} plan</h2>
      {(added.length > 0 || next.description) && (
        <p className="text-xs leading-relaxed text-sidebar-muted">
          {added.length > 0
            ? `Adds ${added.slice(0, 3).join(', ')}${added.length > 3 ? ' and more' : ''}.`
            : next.description}
        </p>
      )}
      <Link
        href={BILLING_HREF}
        className="mt-1 inline-flex h-9 items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-foreground/70"
      >
        Upgrade plan
      </Link>
    </section>
  );
}
