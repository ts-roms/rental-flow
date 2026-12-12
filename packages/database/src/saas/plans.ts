import {
  FEATURE_KEYS,
  type BillingInterval,
  type FeatureKey,
  type PlanInfo,
  type PlanLimits,
} from '@rentflow/types';
import type { Prisma, PrismaClient, SubscriptionPlan } from '../generated/client.js';
import { Decimal, formatMoney } from './money.js';

type Db = PrismaClient | Prisma.TransactionClient;

const ALL_FEATURES: FeatureKey[] = [...FEATURE_KEYS];

/**
 * The initial commercial plans. They are a starting proposal, not billing
 * rules: once a plan exists in the database an administrator owns it, and the
 * seed never overwrites it.
 */
const INITIAL_PLANS = [
  {
    key: 'STARTER',
    name: 'Starter',
    description: 'For a single shop getting started.',
    monthlyPrice: '999.00',
    annualPrice: '9990.00',
    maxUsers: 3,
    maxBranches: 1,
    maxStorageMb: 1024,
    maxBookingsPerMonth: 200,
    maxBusinessTypes: 1,
    features: [] as FeatureKey[],
    sortOrder: 10,
  },
  {
    key: 'BASIC',
    name: 'Basic',
    description: 'For a growing team with a second location.',
    monthlyPrice: '1999.00',
    annualPrice: '19990.00',
    maxUsers: 10,
    maxBranches: 2,
    maxStorageMb: 5120,
    maxBookingsPerMonth: 1000,
    maxBusinessTypes: 2,
    features: ['custom_roles', 'audit_log', 'online_booking', 'pricing_rules'] as FeatureKey[],
    sortOrder: 20,
  },
  {
    key: 'PROFESSIONAL',
    name: 'Professional',
    description: 'For established businesses with several branches.',
    monthlyPrice: '3999.00',
    annualPrice: '39990.00',
    maxUsers: 30,
    maxBranches: 5,
    maxStorageMb: 20480,
    maxBookingsPerMonth: 5000,
    maxBusinessTypes: 5,
    features: [
      'custom_roles',
      'audit_log',
      'ai_assistant',
      'voice_transcription',
      'advanced_reports',
      'online_booking',
      'pricing_rules',
      'maintenance',
      'notification_templates',
    ] as FeatureKey[],
    sortOrder: 30,
  },
  {
    key: 'ENTERPRISE',
    name: 'Enterprise',
    description: 'Custom limits and pricing by agreement.',
    monthlyPrice: null,
    annualPrice: null,
    maxUsers: null,
    maxBranches: null,
    maxStorageMb: null,
    maxBookingsPerMonth: null,
    maxBusinessTypes: null,
    features: ALL_FEATURES,
    sortOrder: 40,
  },
];

/** Creates the initial plans that do not exist yet. Existing plans are left alone. */
export async function ensureInitialPlans(db: Db): Promise<number> {
  const result = await db.subscriptionPlan.createMany({
    data: INITIAL_PLANS.map((plan) => ({ ...plan, currency: 'PHP', trialDays: 14 })),
    skipDuplicates: true,
  });
  return result.count;
}

export function planFeatures(plan: Pick<SubscriptionPlan, 'features'>): FeatureKey[] {
  const raw = Array.isArray(plan.features) ? plan.features : [];
  return ALL_FEATURES.filter((key) => raw.includes(key));
}

export function planLimits(
  plan: Pick<
    SubscriptionPlan,
    'maxUsers' | 'maxBranches' | 'maxStorageMb' | 'maxBookingsPerMonth' | 'maxBusinessTypes'
  >,
): PlanLimits {
  return {
    maxUsers: plan.maxUsers,
    maxBranches: plan.maxBranches,
    maxStorageMb: plan.maxStorageMb,
    maxBookingsPerMonth: plan.maxBookingsPerMonth,
    maxBusinessTypes: plan.maxBusinessTypes,
  };
}

export function planPrice(
  plan: Pick<SubscriptionPlan, 'monthlyPrice' | 'annualPrice'>,
  interval: BillingInterval,
): Decimal | null {
  return interval === 'ANNUAL' ? plan.annualPrice : plan.monthlyPrice;
}

/** A plan's price expressed per month, for comparing plans across intervals. */
export function monthlyEquivalent(
  plan: Pick<SubscriptionPlan, 'monthlyPrice' | 'annualPrice'>,
  interval: BillingInterval,
): Decimal | null {
  const price = planPrice(plan, interval);
  if (price === null) return null;
  return interval === 'ANNUAL' ? price.div(12) : new Decimal(price);
}

export function toPlanInfo(plan: SubscriptionPlan): PlanInfo {
  return {
    id: plan.id,
    key: plan.key,
    name: plan.name,
    description: plan.description,
    currency: plan.currency,
    monthlyPrice: formatMoney(plan.monthlyPrice),
    annualPrice: formatMoney(plan.annualPrice),
    trialDays: plan.trialDays,
    limits: planLimits(plan),
    features: planFeatures(plan),
    isPublic: plan.isPublic,
    isActive: plan.isActive,
    sortOrder: plan.sortOrder,
  };
}
