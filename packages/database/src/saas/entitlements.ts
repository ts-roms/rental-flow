import type { FeatureKey, PlanLimits, SubscriptionStatus } from '@rentflow/types';
import type { SubscriptionPlan } from '../generated/client.js';
import { planFeatures } from './plans.js';
import { effectiveLimits } from './subscriptions.js';

/**
 * What a business is entitled to, decided in one place.
 *
 * On the hosted service the answer comes from the business's subscription and
 * its plan. On a customer's own server it comes from the installation's
 * licence instead. Every check - `@RequireFeature`, the limits, the public
 * site, notification wording - asks the functions below and so follows
 * whichever source is in force, without knowing which it is.
 *
 * A process that runs on-premises registers a source once at start-up
 * (`setEntitlementSource`). With none registered the subscription decides,
 * exactly as before licences existed.
 */
export interface EntitlementGrant {
  /** Whether the business may make changes. */
  usable: boolean;
  features: readonly FeatureKey[];
  limits: PlanLimits;
}

/** Read on every check, so it must be cheap and must not throw. */
export type EntitlementSource = () => EntitlementGrant;

let source: EntitlementSource | null = null;

/** Pass null to go back to subscriptions. */
export function setEntitlementSource(next: EntitlementSource | null): void {
  source = next;
}

/** True when a licence, not the subscription, decides. */
export function entitlementsAreLicensed(): boolean {
  return source !== null;
}

/** Nothing: used when a licence is missing or cannot be read. */
export const NO_ENTITLEMENTS: EntitlementGrant = {
  usable: false,
  features: [],
  limits: {
    maxUsers: 0,
    maxBranches: 0,
    maxStorageMb: 0,
    maxBookingsPerMonth: 0,
    maxBusinessTypes: 0,
  },
};

export function entitledFeatures(plan: Pick<SubscriptionPlan, 'features'>): FeatureKey[] {
  return source ? [...source().features] : planFeatures(plan);
}

/**
 * The subscription status the rest of the code should act on. Under a licence
 * the stored status is ignored: a usable licence reads as ACTIVE and anything
 * else as EXPIRED, which is what makes the business read-only.
 */
export function entitledStatus(status: SubscriptionStatus): SubscriptionStatus {
  if (!source) return status;
  return source().usable ? 'ACTIVE' : 'EXPIRED';
}

export function entitledLimits(subscription: Parameters<typeof effectiveLimits>[0]): PlanLimits {
  return source ? { ...source().limits } : effectiveLimits(subscription);
}
