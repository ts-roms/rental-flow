import { Injectable } from '@nestjs/common';
import {
  entitledLimits,
  entitlementsAreLicensed,
  lockEntitlements,
  measureUsage,
  subscriptionInclude,
} from '@rentflow/database';
import { SaasErrorCodes, type PlanLimits, type UsageInfo } from '@rentflow/types';
import type { TenantTx } from '../../common/database/tenant-db.service.js';
import { AppException } from '../../common/http/app.exception.js';

const limitReached = (message: string) =>
  new AppException(409, SaasErrorCodes.PLAN_LIMIT_REACHED, message);

/**
 * Enforces what a tenant's subscription allows. This is the only place limits
 * are decided: the web application shows them, but never enforces them.
 *
 * Each `assert…` takes a lock that lasts until the caller's transaction ends,
 * so two requests cannot both pass the check and together exceed the limit.
 */
@Injectable()
export class EntitlementsService {
  async current(
    tx: TenantTx,
    tenantId: string,
  ): Promise<{ limits: PlanLimits; usage: UsageInfo; allowance: string; remedy: string }> {
    const subscription = await tx.subscription.findUnique({
      where: { tenantId },
      include: subscriptionInclude,
    });
    if (!subscription) {
      throw new AppException(
        402,
        SaasErrorCodes.SUBSCRIPTION_INACTIVE,
        'This business has no subscription.',
      );
    }
    // The plan's limits, or on-premises the licence's: see entitlements.ts.
    const licensed = entitlementsAreLicensed();
    return {
      limits: entitledLimits(subscription),
      usage: await measureUsage(tx, tenantId),
      allowance: licensed ? 'Your licence' : `Your ${subscription.plan.name} plan`,
      remedy: licensed ? 'Ask your supplier for a larger licence' : 'Upgrade the plan',
    };
  }

  /** Call before creating an invitation. A pending invitation holds a seat. */
  async assertCanAddUser(tx: TenantTx, tenantId: string): Promise<void> {
    await lockEntitlements(tx, tenantId);
    const { limits, usage, allowance, remedy } = await this.current(tx, tenantId);
    if (limits.maxUsers !== null && usage.users >= limits.maxUsers) {
      throw limitReached(
        `${allowance} allows ${limits.maxUsers} ${limits.maxUsers === 1 ? 'user' : 'users'}, counting pending invitations. ${remedy} or remove someone first.`,
      );
    }
  }

  /** Call before creating or reactivating a branch. */
  async assertCanAddBranch(tx: TenantTx, tenantId: string): Promise<void> {
    await lockEntitlements(tx, tenantId);
    const { limits, usage, allowance, remedy } = await this.current(tx, tenantId);
    if (limits.maxBranches !== null && usage.branches >= limits.maxBranches) {
      throw limitReached(
        `${allowance} allows ${limits.maxBranches} active ${limits.maxBranches === 1 ? 'branch' : 'branches'}. ${remedy} or deactivate a branch first.`,
      );
    }
  }

  /**
   * Call before creating bookings. `count` is how many are about to be made
   * (more than one for a repeating series). Plans without a monthly limit take
   * no lock, so they never queue behind one another here.
   */
  async assertCanAddBookings(tx: TenantTx, tenantId: string, count = 1): Promise<void> {
    const first = await this.current(tx, tenantId);
    if (first.limits.maxBookingsPerMonth === null) return;
    await lockEntitlements(tx, tenantId);
    const { limits, usage, allowance, remedy } = await this.current(tx, tenantId);
    const max = limits.maxBookingsPerMonth;
    if (max !== null && usage.bookingsThisMonth + count > max) {
      throw limitReached(
        `${allowance} allows ${max} bookings a month and ${usage.bookingsThisMonth} have been made. ${remedy} to take more.`,
      );
    }
  }

  /**
   * Call before a main category comes into use: creating one (from a template
   * or blank), restoring an archived one, or making a subcategory a main one.
   * Subcategories are not counted.
   */
  async assertCanAddBusinessType(tx: TenantTx, tenantId: string): Promise<void> {
    await lockEntitlements(tx, tenantId);
    const { limits, usage, allowance, remedy } = await this.current(tx, tenantId);
    const max = limits.maxBusinessTypes;
    if (max !== null && usage.businessTypes >= max) {
      throw limitReached(
        `${allowance} allows ${max} main ${max === 1 ? 'category' : 'categories'} and you have ${usage.businessTypes}. ${remedy}${entitlementsAreLicensed() ? '' : ' or add extra categories in Billing'} to add another. Subcategories are not counted.`,
      );
    }
  }

  /** Call before accepting a file of `bytes` bytes. */
  async assertCanStore(tx: TenantTx, tenantId: string, bytes: number): Promise<void> {
    const first = await this.current(tx, tenantId);
    if (first.limits.maxStorageMb === null) return;
    await lockEntitlements(tx, tenantId);
    const { limits, usage, allowance, remedy } = await this.current(tx, tenantId);
    const max = limits.maxStorageMb;
    if (max !== null && usage.storageBytes + bytes > max * 1024 * 1024) {
      throw limitReached(
        `${allowance} includes ${max} MB of file storage and this file would go past it. Remove files, or: ${remedy.toLowerCase()}.`,
      );
    }
  }
}
