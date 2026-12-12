import type { BillingCycleResult } from '@rentflow/types';
import type { PrismaClient } from '../generated/client.js';
import { issueInvoice } from './invoices.js';
import { addDays, addInterval } from './money.js';
import { planPrice } from './plans.js';
import { loadPlatformSettings } from './settings.js';
import {
  effectiveLimits,
  extraCategoryLines,
  lineDescription,
  lockSubscription,
  measureUsage,
} from './subscriptions.js';

/** Something the cycle did that a person should be told about. */
export interface BillingEvent {
  type:
    | 'INVOICE_ISSUED'
    | 'PAST_DUE'
    | 'EXPIRED'
    | 'CANCELLED'
    | 'DOWNGRADE_SKIPPED'
    | 'TRIAL_ENDED'
    | 'TRIAL_ARCHIVED'
    | 'TRIAL_PURGED';
  tenantId: string;
  invoiceId?: string;
}

/** A subscription that fell far behind catches up at most this many periods per run. */
const MAX_PERIODS_PER_RUN = 36;

/** Removing a whole business touches every table; allow it longer than a normal transaction. */
const PURGE_TIMEOUT_MS = 120_000;

const exceeds = (used: number, limit: number | null): boolean => limit !== null && used > limit;

/**
 * Moves every subscription to where the calendar says it should be. Safe to
 * run at any time and any number of times: each step re-checks its condition
 * under a row lock, so a second run (or a concurrent one) finds nothing to do.
 *
 *   1. A period that has ended: cancel if asked to, otherwise start the next
 *      period (applying a pending downgrade) and issue its invoice. A trial
 *      that ends on a priced plan is locked (EXPIRED) until that first invoice
 *      is paid; `trialEndsAt` stays set to mark it as an unpaid trial.
 *   2. An open invoice past its due date makes an active subscription PAST_DUE.
 *   3. Past due for longer than the grace period: EXPIRED.
 *   4. An unpaid trial still locked after `trialArchiveDays`: the business is
 *      archived. Its data is kept and an administrator can restore it.
 *   5. An unpaid trial archived for `trialPurgeDays`: the business is removed
 *      for good by the database's own routine, which checks all of this again.
 */
export async function runBillingCycle(
  db: PrismaClient,
  now = new Date(),
): Promise<{ result: BillingCycleResult; events: BillingEvent[] }> {
  const result: BillingCycleResult = {
    invoicesIssued: 0,
    renewed: 0,
    cancelled: 0,
    markedPastDue: 0,
    expired: 0,
    trialsEnded: 0,
    trialsArchived: 0,
    trialsPurged: 0,
  };
  const events: BillingEvent[] = [];
  const settings = await loadPlatformSettings(db);

  // --- 1. Period rollover ---------------------------------------------------
  const due = await db.subscription.findMany({
    where: {
      status: { in: ['TRIALING', 'ACTIVE', 'PAST_DUE'] },
      currentPeriodEnd: { lte: now },
      tenant: { status: { not: 'ARCHIVED' } },
    },
    select: { tenantId: true },
  });

  for (const { tenantId } of due) {
    for (let step = 0; step < MAX_PERIODS_PER_RUN; step += 1) {
      const more = await db.$transaction(async (tx) => {
        const subscription = await lockSubscription(tx, tenantId);
        const rollable = ['TRIALING', 'ACTIVE', 'PAST_DUE'].includes(subscription.status);
        if (!rollable || subscription.currentPeriodEnd > now) return false;

        if (subscription.cancelAtPeriodEnd) {
          await tx.subscription.update({
            where: { id: subscription.id },
            data: { status: 'CANCELLED', cancelledAt: now },
          });
          result.cancelled += 1;
          events.push({ type: 'CANCELLED', tenantId });
          return false;
        }

        // A pending downgrade applies only if usage still fits the smaller plan.
        let plan = subscription.plan;
        let interval = subscription.interval;
        if (subscription.pendingPlanId) {
          const pending = await tx.subscriptionPlan.findUnique({
            where: { id: subscription.pendingPlanId },
          });
          const usage = await measureUsage(tx, tenantId, now);
          const limits = pending ? effectiveLimits({ ...subscription, plan: pending }) : null;
          const fits =
            pending?.isActive &&
            limits &&
            !exceeds(usage.users, limits.maxUsers) &&
            !exceeds(usage.branches, limits.maxBranches);
          if (pending && fits) {
            plan = pending;
            interval = subscription.pendingInterval ?? interval;
          } else {
            events.push({ type: 'DOWNGRADE_SKIPPED', tenantId });
          }
        }

        const periodStart = subscription.currentPeriodEnd;
        const periodEnd = addInterval(periodStart, interval);
        const price = planPrice(plan, interval);
        if (price !== null) {
          const invoice = await issueInvoice(tx, {
            tenantId,
            subscriptionId: subscription.id,
            currency: plan.currency,
            periodStart,
            periodEnd,
            lines: [
              { description: lineDescription(plan.name, interval), amount: price },
              ...extraCategoryLines({ ...subscription, plan }, interval, settings),
            ],
            settings,
            now,
          });
          result.invoicesIssued += 1;
          events.push({ type: 'INVOICE_ISSUED', tenantId, invoiceId: invoice.id });
        }
        // A free trial on a priced plan does not carry on unpaid: the business
        // is locked until the first invoice is paid. A plan priced by agreement
        // has no invoice to wait for, so it simply becomes active.
        const trialLocked = subscription.status === 'TRIALING' && price !== null;
        await tx.subscription.update({
          where: { id: subscription.id },
          data: {
            planId: plan.id,
            interval,
            status: trialLocked
              ? 'EXPIRED'
              : subscription.status === 'TRIALING'
                ? 'ACTIVE'
                : subscription.status,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
            // Kept on a locked trial: it is when the lock began (see step 4).
            trialEndsAt: trialLocked ? periodStart : null,
            pendingPlanId: null,
            pendingInterval: null,
          },
        });
        if (trialLocked) {
          result.trialsEnded += 1;
          events.push({ type: 'TRIAL_ENDED', tenantId });
          return false;
        }
        result.renewed += 1;
        return periodEnd <= now;
      });
      if (!more) break;
    }
  }

  // --- 2. Overdue invoices → PAST_DUE ----------------------------------------
  const overdue = await db.subscription.findMany({
    where: {
      status: 'ACTIVE',
      invoices: { some: { status: 'OPEN', dueAt: { lt: now } } },
    },
    select: { id: true, tenantId: true },
  });
  for (const subscription of overdue) {
    const changed = await db.subscription.updateMany({
      where: { id: subscription.id, status: 'ACTIVE' },
      data: { status: 'PAST_DUE' },
    });
    if (changed.count === 1) {
      result.markedPastDue += 1;
      events.push({ type: 'PAST_DUE', tenantId: subscription.tenantId });
    }
  }

  // --- 3. Past the grace period → EXPIRED -------------------------------------
  const graceCutoff = addDays(now, -settings.gracePeriodDays);
  const lapsed = await db.subscription.findMany({
    where: {
      status: 'PAST_DUE',
      invoices: { some: { status: 'OPEN', dueAt: { lt: graceCutoff } } },
    },
    select: { id: true, tenantId: true },
  });
  for (const subscription of lapsed) {
    const changed = await db.subscription.updateMany({
      where: { id: subscription.id, status: 'PAST_DUE' },
      data: { status: 'EXPIRED' },
    });
    if (changed.count === 1) {
      result.expired += 1;
      events.push({ type: 'EXPIRED', tenantId: subscription.tenantId });
    }
  }

  // --- 4. Unpaid trials still locked → business archived -----------------------
  const archiveCutoff = addDays(now, -settings.trialArchiveDays);
  const abandoned = await db.subscription.findMany({
    where: {
      status: 'EXPIRED',
      trialEndsAt: { not: null, lte: archiveCutoff },
      tenant: { status: { not: 'ARCHIVED' } },
    },
    select: { tenantId: true },
  });
  for (const { tenantId } of abandoned) {
    const archived = await db.$transaction(async (tx) => {
      const subscription = await lockSubscription(tx, tenantId);
      if (
        subscription.status !== 'EXPIRED' ||
        !subscription.trialEndsAt ||
        subscription.trialEndsAt > archiveCutoff
      ) {
        return false;
      }
      const changed = await tx.tenant.updateMany({
        where: { id: tenantId, status: { not: 'ARCHIVED' } },
        data: { status: 'ARCHIVED', archivedAt: now },
      });
      if (changed.count === 0) return false;
      // Open sessions lose the business, as when an administrator archives it.
      await tx.session.updateMany({
        where: { tenantId, revokedAt: null },
        data: { tenantId: null },
      });
      await tx.auditLog.create({
        data: {
          tenantId,
          actorUserId: null,
          action: 'tenant.archived',
          entityType: 'tenant',
          entityId: tenantId,
          metadata: {
            reason: 'trial_unpaid',
            trialEndedAt: subscription.trialEndsAt.toISOString(),
          },
        },
      });
      return true;
    });
    if (archived) {
      result.trialsArchived += 1;
      events.push({ type: 'TRIAL_ARCHIVED', tenantId });
    }
  }

  // --- 5. Unpaid trials archived long enough → removed for good ------------------
  const purgeCutoff = addDays(now, -settings.trialPurgeDays);
  const forgotten = await db.tenant.findMany({
    where: {
      status: 'ARCHIVED',
      archivedAt: { lte: purgeCutoff },
      subscription: { status: 'EXPIRED', trialEndsAt: { not: null } },
    },
    select: { id: true },
  });
  for (const { id } of forgotten) {
    // The routine decides for itself whether the business qualifies (archived
    // long enough, trial never paid) and removes all of it or none of it.
    const rows = await db.$transaction(
      (tx) => tx.$queryRaw<{ purged: boolean }[]>`
        SELECT purge_unpaid_trial_tenant(${id}::uuid) AS purged`,
      { timeout: PURGE_TIMEOUT_MS },
    );
    if (rows[0]?.purged) {
      result.trialsPurged += 1;
      events.push({ type: 'TRIAL_PURGED', tenantId: id });
    }
  }

  return { result, events };
}
