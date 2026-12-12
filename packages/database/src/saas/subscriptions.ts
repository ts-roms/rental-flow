import {
  USABLE_SUBSCRIPTION_STATUSES,
  type BillingInterval,
  type PlanLimits,
  type PlatformSettings,
  type SubscriptionInfo,
  type UsageInfo,
} from '@rentflow/types';
import type { Prisma, PrismaClient, SubscriptionPlan } from '../generated/client.js';
import { BillingError, issueInvoice, type InvoiceLineDraft } from './invoices.js';
import { Decimal, ZERO, addDays, addInterval, money, unusedCredit } from './money.js';
import { monthlyEquivalent, planLimits, planPrice, toPlanInfo } from './plans.js';
import { loadPlatformSettings } from './settings.js';

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

export const subscriptionInclude = {
  plan: true,
  pendingPlan: { select: { id: true, key: true, name: true } },
} as const satisfies Prisma.SubscriptionInclude;

export type SubscriptionWithPlan = Prisma.SubscriptionGetPayload<{
  include: typeof subscriptionInclude;
}>;

export function toSubscriptionInfo(subscription: SubscriptionWithPlan): SubscriptionInfo {
  return {
    id: subscription.id,
    status: subscription.status,
    interval: subscription.interval,
    plan: toPlanInfo(subscription.plan),
    currentPeriodStart: subscription.currentPeriodStart.toISOString(),
    currentPeriodEnd: subscription.currentPeriodEnd.toISOString(),
    trialEndsAt: subscription.trialEndsAt?.toISOString() ?? null,
    cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
    pendingPlan: subscription.pendingPlan,
    pendingInterval: subscription.pendingInterval,
    extras: {
      users: subscription.extraUsers,
      branches: subscription.extraBranches,
      storageMb: subscription.extraStorageMb,
      businessTypes: subscription.extraBusinessTypes,
    },
  };
}

const plus = (limit: number | null, extra: number): number | null =>
  limit === null ? null : limit + extra;

/** What the tenant may use: the plan's limits plus purchased extras. */
export function effectiveLimits(subscription: {
  plan: Pick<
    SubscriptionPlan,
    'maxUsers' | 'maxBranches' | 'maxStorageMb' | 'maxBookingsPerMonth' | 'maxBusinessTypes'
  >;
  extraUsers: number;
  extraBranches: number;
  extraStorageMb: number;
  extraBusinessTypes?: number;
}): PlanLimits {
  const limits = planLimits(subscription.plan);
  return {
    maxUsers: plus(limits.maxUsers, subscription.extraUsers),
    maxBranches: plus(limits.maxBranches, subscription.extraBranches),
    maxStorageMb: plus(limits.maxStorageMb, subscription.extraStorageMb),
    maxBookingsPerMonth: limits.maxBookingsPerMonth,
    maxBusinessTypes: plus(limits.maxBusinessTypes, subscription.extraBusinessTypes ?? 0),
  };
}

/**
 * Current usage, counted from the records themselves so it can never drift.
 * A pending invitation holds a seat: otherwise a business could invite past
 * its limit and have every invitation accepted.
 */
export async function measureUsage(db: Db, tenantId: string, now = new Date()): Promise<UsageInfo> {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [members, invitations, branches, bookingsThisMonth, stored, pictures, businessTypes] =
    await Promise.all([
      db.tenantMembership.count({ where: { tenantId } }),
      db.userInvitation.count({
        where: { tenantId, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
      }),
      db.branch.count({ where: { tenantId, status: 'ACTIVE' } }),
      db.booking.count({ where: { tenantId, createdAt: { gte: monthStart } } }),
      // Pending uploads count too, so a limit cannot be passed by starting many at once.
      db.document.aggregate({ where: { tenantId }, _sum: { sizeBytes: true } }),
      db.storeImage.aggregate({ where: { tenantId }, _sum: { sizeBytes: true } }),
      // Main categories in use: subcategories and archived ones are not counted.
      db.rentalCategory.count({ where: { tenantId, parentId: null, status: 'ACTIVE' } }),
    ]);
  return {
    users: members + invitations,
    branches,
    bookingsThisMonth,
    storageBytes: (stored._sum.sizeBytes ?? 0) + (pictures._sum.sizeBytes ?? 0),
    businessTypes,
  };
}

const exceeds = (used: number, limit: number | null): boolean => limit !== null && used > limit;

function assertUsageFits(usage: UsageInfo, limits: PlanLimits, planName: string): void {
  if (exceeds(usage.users, limits.maxUsers)) {
    throw new BillingError(
      'PLAN_LIMIT_REACHED',
      `${planName} allows ${limits.maxUsers} users and you have ${usage.users}, counting pending invitations. Remove some first.`,
    );
  }
  if (exceeds(usage.branches, limits.maxBranches)) {
    throw new BillingError(
      'PLAN_LIMIT_REACHED',
      `${planName} allows ${limits.maxBranches} active branches and you have ${usage.branches}. Deactivate some first.`,
    );
  }
}

/**
 * Serialises everything that counts a tenant's usage against its limits:
 * inviting a user, adding a branch, changing plan. Held until the transaction
 * ends. An advisory lock is used because the tenant's own database role may
 * not lock the subscription row (it has no write access to it).
 */
export async function lockEntitlements(tx: Tx, tenantId: string): Promise<void> {
  await tx.$queryRaw`
    SELECT pg_advisory_xact_lock(hashtextextended('entitlements:' || ${tenantId}, 0))::text`;
}

/** Locks the tenant's subscription row for the rest of the transaction. */
export async function lockSubscription(tx: Tx, tenantId: string): Promise<SubscriptionWithPlan> {
  await lockEntitlements(tx, tenantId);
  await tx.$queryRaw`SELECT id FROM subscriptions WHERE tenant_id = ${tenantId}::uuid FOR UPDATE`;
  const subscription = await tx.subscription.findUnique({
    where: { tenantId },
    include: subscriptionInclude,
  });
  if (!subscription) throw new BillingError('NOT_FOUND', 'This business has no subscription.');
  return subscription;
}

// ---------------------------------------------------------------------------
// Starting a subscription
// ---------------------------------------------------------------------------

/**
 * Gives a tenant what every tenant must have: a subscription, a default
 * branch, and a settings row. Idempotent, so it serves both registration and
 * the seed's backfill of tenants created before these existed.
 */
export async function provisionTenantDefaults(
  tx: Tx,
  tenantId: string,
  now = new Date(),
): Promise<void> {
  const settings = await loadPlatformSettings(tx);

  if (!(await tx.subscription.findUnique({ where: { tenantId }, select: { id: true } }))) {
    const plan =
      (await tx.subscriptionPlan.findFirst({
        where: { key: settings.defaultPlanKey, isActive: true },
      })) ??
      (await tx.subscriptionPlan.findFirst({
        where: { isActive: true, isPublic: true },
        orderBy: { sortOrder: 'asc' },
      }));
    if (!plan) throw new Error('No subscription plan exists. Run "pnpm db:seed" first.');

    if (plan.trialDays > 0) {
      const trialEndsAt = addDays(now, plan.trialDays);
      await tx.subscription.create({
        data: {
          tenantId,
          planId: plan.id,
          status: 'TRIALING',
          interval: 'MONTHLY',
          currentPeriodStart: now,
          currentPeriodEnd: trialEndsAt,
          trialEndsAt,
        },
      });
    } else {
      const periodEnd = addInterval(now, 'MONTHLY');
      const subscription = await tx.subscription.create({
        data: {
          tenantId,
          planId: plan.id,
          status: 'ACTIVE',
          interval: 'MONTHLY',
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
        },
      });
      const price = planPrice(plan, 'MONTHLY');
      if (price !== null) {
        await issueInvoice(tx, {
          tenantId,
          subscriptionId: subscription.id,
          currency: plan.currency,
          periodStart: now,
          periodEnd,
          lines: [{ description: lineDescription(plan.name, 'MONTHLY'), amount: price }],
          settings,
          now,
        });
      }
    }
  }

  if ((await tx.branch.count({ where: { tenantId } })) === 0) {
    await tx.branch.create({
      data: { tenantId, code: 'MAIN', name: 'Main branch', isDefault: true },
    });
  }

  await tx.businessSettings.upsert({
    where: { tenantId },
    create: { tenantId, businessHours: DEFAULT_BUSINESS_HOURS },
    update: {},
  });
}

const WEEKDAY_HOURS = { open: '09:00', close: '18:00' };
export const DEFAULT_BUSINESS_HOURS = {
  mon: WEEKDAY_HOURS,
  tue: WEEKDAY_HOURS,
  wed: WEEKDAY_HOURS,
  thu: WEEKDAY_HOURS,
  fri: WEEKDAY_HOURS,
  sat: WEEKDAY_HOURS,
  sun: null,
};

export const lineDescription = (planName: string, interval: BillingInterval): string =>
  `${planName} plan, ${interval === 'ANNUAL' ? 'annual' : 'monthly'} subscription`;

// ---------------------------------------------------------------------------
// Changing a subscription
// ---------------------------------------------------------------------------

export type PlanChangeOutcome = 'SWITCHED_IN_TRIAL' | 'UPGRADED' | 'SCHEDULED' | 'REACTIVATED';

/**
 * A tenant's own plan change.
 *
 * - In a trial: the plan switches at once; the trial carries on; no invoice.
 * - To a dearer plan (or monthly → annual): applies now. A new period starts,
 *   an invoice is issued for it, and the unused part of what was already paid
 *   for the old period is credited.
 * - To a cheaper plan: waits for the end of the paid period.
 * - From an ended subscription: starts a new period now and issues an invoice.
 * - To a plan priced by agreement: refused, unless the platform marks its prices
 *   as demo prices. Then the plan switches at once and nothing is invoiced, the
 *   same as an administrator putting the business on it.
 *
 * In every case current usage must fit the new plan.
 */
export async function changePlan(
  tx: Tx,
  tenantId: string,
  target: { planId: string; interval: BillingInterval },
  now: Date,
): Promise<PlanChangeOutcome> {
  const subscription = await lockSubscription(tx, tenantId);
  const plan = await tx.subscriptionPlan.findUnique({ where: { id: target.planId } });
  if (!plan || !plan.isActive || !plan.isPublic) {
    throw new BillingError('NOT_FOUND', 'That plan is not available.');
  }
  const settings = await loadPlatformSettings(tx);
  const price = planPrice(plan, target.interval);
  if (price === null && !settings.demoPrices) {
    throw new BillingError(
      'INVALID_STATE',
      `${plan.name} is priced by agreement. Contact us to switch to it.`,
    );
  }
  if (subscription.planId === plan.id && subscription.interval === target.interval) {
    if (USABLE_SUBSCRIPTION_STATUSES.includes(subscription.status)) {
      throw new BillingError('INVALID_STATE', 'You are already on this plan.');
    }
  }
  assertUsageFits(
    await measureUsage(tx, tenantId, now),
    effectiveLimits({ ...subscription, plan }),
    plan.name,
  );

  const clearPending = { pendingPlanId: null, pendingInterval: null };

  if (subscription.status === 'TRIALING') {
    await tx.subscription.update({
      where: { id: subscription.id },
      data: { planId: plan.id, interval: target.interval, ...clearPending },
    });
    return 'SWITCHED_IN_TRIAL';
  }

  const ended = !USABLE_SUBSCRIPTION_STATUSES.includes(subscription.status);

  if (price === null) {
    // Demo prices only. Nothing is charged for it; any unpaid invoice for the
    // period it replaces is owed no longer.
    await tx.invoice.updateMany({
      where: {
        subscriptionId: subscription.id,
        status: 'OPEN',
        payments: { none: {} },
        periodEnd: { gte: subscription.currentPeriodStart },
      },
      data: { status: 'VOID', voidedAt: now, voidReason: 'Superseded by a plan change' },
    });
    const periodEnd = addInterval(now, target.interval);
    await tx.subscription.update({
      where: { id: subscription.id },
      data: {
        planId: plan.id,
        interval: target.interval,
        status: 'ACTIVE',
        ...(ended ? { currentPeriodStart: now, currentPeriodEnd: periodEnd } : {}),
        trialEndsAt: null,
        cancelAtPeriodEnd: false,
        cancelledAt: null,
        ...clearPending,
      },
    });
    return ended ? 'REACTIVATED' : 'UPGRADED';
  }

  const currentMonthly = monthlyEquivalent(subscription.plan, subscription.interval);
  const targetMonthly = monthlyEquivalent(plan, target.interval)!;
  const isUpgrade =
    ended ||
    currentMonthly === null ||
    targetMonthly.gt(currentMonthly) ||
    (targetMonthly.eq(currentMonthly) && target.interval === 'ANNUAL');

  if (!isUpgrade) {
    await tx.subscription.update({
      where: { id: subscription.id },
      data: { pendingPlanId: plan.id, pendingInterval: target.interval },
    });
    return 'SCHEDULED';
  }

  // Money already paid for the period being cut short becomes a credit.
  const currentInvoices = await tx.invoice.findMany({
    where: {
      subscriptionId: subscription.id,
      // The period's own invoice, and any issued part-way through it for extra categories.
      OR: [
        { periodStart: subscription.currentPeriodStart },
        {
          periodEnd: subscription.currentPeriodEnd,
          periodStart: { gt: subscription.currentPeriodStart },
        },
      ],
      status: { in: ['OPEN', 'PAID'] },
    },
    include: { payments: true },
  });
  let credit = ZERO;
  for (const invoice of currentInvoices) {
    if (invoice.status === 'PAID' && !ended) {
      credit = credit.add(
        unusedCredit(invoice.subtotal, invoice.periodStart, invoice.periodEnd, now),
      );
    } else if (invoice.status === 'OPEN' && invoice.payments.length === 0) {
      // Never paid, and its period is being replaced: nothing is owed for it.
      await tx.invoice.update({
        where: { id: invoice.id },
        data: { status: 'VOID', voidedAt: now, voidReason: 'Superseded by a plan change' },
      });
    }
  }

  const periodEnd = addInterval(now, target.interval);
  const lines: InvoiceLineDraft[] = [
    { description: lineDescription(plan.name, target.interval), amount: price },
    ...extraCategoryLines({ ...subscription, plan }, target.interval, settings),
  ];
  if (credit.gt(0)) {
    lines.push({
      description: `Credit for unused time on ${subscription.plan.name} (${money(credit)})`,
      amount: credit.neg(),
    });
  }
  await issueInvoice(tx, {
    tenantId,
    subscriptionId: subscription.id,
    currency: plan.currency,
    periodStart: now,
    periodEnd,
    lines,
    settings,
    now,
  });
  await tx.subscription.update({
    where: { id: subscription.id },
    data: {
      planId: plan.id,
      interval: target.interval,
      status: 'ACTIVE',
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
      trialEndsAt: null,
      cancelAtPeriodEnd: false,
      cancelledAt: null,
      ...clearPending,
    },
  });
  return ended ? 'REACTIVATED' : 'UPGRADED';
}

export async function cancelPendingChange(tx: Tx, tenantId: string): Promise<void> {
  const subscription = await lockSubscription(tx, tenantId);
  if (!subscription.pendingPlanId) {
    throw new BillingError('INVALID_STATE', 'There is no pending plan change.');
  }
  await tx.subscription.update({
    where: { id: subscription.id },
    data: { pendingPlanId: null, pendingInterval: null },
  });
}

/** Stops renewal. The business keeps working until the period it has ends. */
export async function setCancelAtPeriodEnd(
  tx: Tx,
  tenantId: string,
  cancel: boolean,
): Promise<void> {
  const subscription = await lockSubscription(tx, tenantId);
  if (!USABLE_SUBSCRIPTION_STATUSES.includes(subscription.status)) {
    throw new BillingError(
      'INVALID_STATE',
      'This subscription has already ended. Choose a plan to start again.',
    );
  }
  if (subscription.cancelAtPeriodEnd === cancel) {
    throw new BillingError(
      'INVALID_STATE',
      cancel
        ? 'This subscription is already set to cancel.'
        : 'This subscription is not cancelling.',
    );
  }
  await tx.subscription.update({
    where: { id: subscription.id },
    data: { cancelAtPeriodEnd: cancel },
  });
}

/**
 * An administrator's direct change: any plan (public or not), extras, and the
 * trial end. No invoice is issued and usage is not checked — this is the tool
 * for agreements made outside the product. Billing continues from the current
 * period.
 */
export async function adminSetSubscription(
  tx: Tx,
  tenantId: string,
  input: {
    planId: string;
    interval: BillingInterval;
    extraUsers: number;
    extraBranches: number;
    extraStorageMb: number;
    extraBusinessTypes?: number;
    trialEndsAt: Date | null;
  },
  now: Date,
): Promise<void> {
  const subscription = await lockSubscription(tx, tenantId);
  const plan = await tx.subscriptionPlan.findUnique({ where: { id: input.planId } });
  if (!plan) throw new BillingError('NOT_FOUND', 'That plan was not found.');

  let trial = {};
  if (input.trialEndsAt) {
    if (subscription.status !== 'TRIALING') {
      throw new BillingError(
        'INVALID_STATE',
        'The trial end can only be changed while the subscription is trialing.',
        'trialEndsAt',
      );
    }
    if (input.trialEndsAt <= now) {
      throw new BillingError('VALIDATION_FAILED', 'Choose a time in the future.', 'trialEndsAt');
    }
    trial = { trialEndsAt: input.trialEndsAt, currentPeriodEnd: input.trialEndsAt };
  }

  await tx.subscription.update({
    where: { id: subscription.id },
    data: {
      planId: plan.id,
      interval: input.interval,
      extraUsers: input.extraUsers,
      extraBranches: input.extraBranches,
      extraStorageMb: input.extraStorageMb,
      ...(input.extraBusinessTypes === undefined
        ? {}
        : { extraBusinessTypes: input.extraBusinessTypes }),
      pendingPlanId: null,
      pendingInterval: null,
      ...trial,
    },
  });
}

// ---------------------------------------------------------------------------
// Extra main categories
// ---------------------------------------------------------------------------

/** What one extra main category costs for one period, or null when extras are not sold. */
export function extraCategoryPrice(
  settings: Pick<PlatformSettings, 'extraCategoryPrice'>,
  interval: BillingInterval,
): Decimal | null {
  if (settings.extraCategoryPrice === null) return null;
  const monthly = new Decimal(settings.extraCategoryPrice);
  return interval === 'ANNUAL' ? monthly.mul(12) : monthly;
}

const extraCategoriesLabel = (count: number): string =>
  count === 1 ? '1 extra category' : `${count} extra categories`;

/**
 * The invoice lines for a subscription's extra categories over one whole
 * period. None when it has no extras, when they are not sold, or when the plan
 * has no limit to extend.
 */
export function extraCategoryLines(
  subscription: { extraBusinessTypes: number; plan: Pick<SubscriptionPlan, 'maxBusinessTypes'> },
  interval: BillingInterval,
  settings: Pick<PlatformSettings, 'extraCategoryPrice'>,
): InvoiceLineDraft[] {
  const unit = extraCategoryPrice(settings, interval);
  const count = subscription.extraBusinessTypes;
  if (unit === null || count <= 0 || subscription.plan.maxBusinessTypes === null) return [];
  return [
    {
      description: `${extraCategoriesLabel(count)}, ${interval === 'ANNUAL' ? 'annual' : 'monthly'} (${money(unit)} each)`,
      amount: unit.mul(count),
    },
  ];
}

export type ExtraCategoriesOutcome = 'UNCHANGED' | 'ADDED_IN_TRIAL' | 'ADDED' | 'REDUCED';

/**
 * A business sets how many extra main categories it pays for.
 *
 * - More, in a trial: allowed at once; they are on the first invoice.
 * - More, on a paid subscription: allowed at once, and an invoice is issued
 *   for the added ones for the rest of the current period.
 * - Fewer: applies at once if the categories in use still fit. What was paid
 *   for the current period is not returned; the next invoice is lower.
 */
export async function setExtraCategories(
  tx: Tx,
  tenantId: string,
  count: number,
  now: Date,
): Promise<{ outcome: ExtraCategoriesOutcome; invoiceId: string | null }> {
  await lockEntitlements(tx, tenantId);
  const subscription = await lockSubscription(tx, tenantId);
  const current = subscription.extraBusinessTypes;
  if (count === current) return { outcome: 'UNCHANGED', invoiceId: null };

  const included = subscription.plan.maxBusinessTypes;
  if (included === null) {
    throw new BillingError(
      'INVALID_STATE',
      `${subscription.plan.name} already allows any number of categories.`,
    );
  }

  if (count < current) {
    const usage = await measureUsage(tx, tenantId, now);
    if (usage.businessTypes > included + count) {
      throw new BillingError(
        'PLAN_LIMIT_REACHED',
        `You have ${usage.businessTypes} main categories and that would allow ${included + count}. Archive or delete some first.`,
        'count',
      );
    }
    await tx.subscription.update({
      where: { id: subscription.id },
      data: { extraBusinessTypes: count },
    });
    return { outcome: 'REDUCED', invoiceId: null };
  }

  const settings = await loadPlatformSettings(tx);
  const unit = extraCategoryPrice(settings, subscription.interval);
  if (unit === null) {
    throw new BillingError(
      'INVALID_STATE',
      'Extra categories are not available. Upgrade your plan to add more.',
    );
  }
  if (!USABLE_SUBSCRIPTION_STATUSES.includes(subscription.status)) {
    throw new BillingError(
      'INVALID_STATE',
      'Your subscription is not active. Settle it before adding extra categories.',
    );
  }

  await tx.subscription.update({
    where: { id: subscription.id },
    data: { extraBusinessTypes: count },
  });
  // A trial pays nothing yet, and a plan priced by agreement is invoiced outside the product.
  if (
    subscription.status === 'TRIALING' ||
    planPrice(subscription.plan, subscription.interval) === null
  ) {
    return { outcome: 'ADDED_IN_TRIAL', invoiceId: null };
  }

  // The added ones, for what is left of the period already paid for.
  const added = count - current;
  const length =
    subscription.currentPeriodEnd.getTime() - subscription.currentPeriodStart.getTime();
  const remaining = subscription.currentPeriodEnd.getTime() - now.getTime();
  const share = length > 0 && remaining > 0 ? new Decimal(remaining).div(length) : new Decimal(0);
  const amount = unit.mul(added).mul(Decimal.min(share, 1));
  const invoice = await issueInvoice(tx, {
    tenantId,
    subscriptionId: subscription.id,
    currency: subscription.plan.currency,
    periodStart: now,
    periodEnd: subscription.currentPeriodEnd,
    lines: [
      {
        description: `${extraCategoriesLabel(added)} for the rest of this period (${money(unit)} each for a full ${subscription.interval === 'ANNUAL' ? 'year' : 'month'})`,
        amount,
      },
    ],
    settings,
    now,
  });
  return { outcome: 'ADDED', invoiceId: invoice.id };
}

/**
 * After a payment or a void: a subscription held back only by overdue
 * invoices becomes active again once none are overdue.
 */
export async function settleAfterInvoiceChange(
  tx: Tx,
  subscriptionId: string,
  now: Date,
): Promise<boolean> {
  const subscription = await tx.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
  if (subscription.status !== 'PAST_DUE' && subscription.status !== 'EXPIRED') return false;
  const overdue = await tx.invoice.count({
    where: { subscriptionId, status: 'OPEN', dueAt: { lt: now } },
  });
  if (overdue > 0) return false;
  // A trial that ended unpaid is over once its first invoice is settled.
  await tx.subscription.update({
    where: { id: subscriptionId },
    data: { status: 'ACTIVE', trialEndsAt: null },
  });
  return true;
}
