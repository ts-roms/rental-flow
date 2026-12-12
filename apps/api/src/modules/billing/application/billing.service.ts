import { Injectable } from '@nestjs/common';
import {
  Decimal,
  ZERO,
  cancelPendingChange,
  changePlan,
  entitledLimits,
  invoiceInclude,
  loadPlatformSettings,
  measureUsage,
  money,
  paidOn,
  setCancelAtPeriodEnd,
  setExtraCategories,
  subscriptionInclude,
  toInvoiceInfo,
  toPlanInfo,
  toSubscriptionInfo,
} from '@rentflow/database';
import {
  SaasErrorCodes,
  type BillingOverview,
  type InvoiceInfo,
  type PlanInfo,
  type PricingNotice,
} from '@rentflow/types';
import type { ChangePlanInput, ExtraCategoriesInput } from '@rentflow/validation';
import { PlatformPrismaService } from '../../../common/database/platform-prisma.service.js';
import { TenantDb } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';

/**
 * A business's view of its own subscription.
 *
 * Reads go through the tenant connection, where row-level security confines
 * them to the business's own rows. The tenant's database role cannot write to
 * billing tables at all, so the few changes a business may make to its own
 * subscription run on the platform connection — always for the tenant of the
 * authenticated session, never one named in the request.
 */
@Injectable()
export class BillingService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly platform: PlatformPrismaService,
    private readonly audit: AuditService,
  ) {}

  overview(): Promise<BillingOverview> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const subscription = await tx.subscription.findUnique({
        where: { tenantId },
        include: subscriptionInclude,
      });
      if (!subscription) {
        throw new AppException(
          404,
          SaasErrorCodes.SUBSCRIPTION_INACTIVE,
          'This business has no subscription.',
        );
      }
      const open = await tx.invoice.findMany({
        where: { tenantId, status: 'OPEN' },
        include: { payments: { select: { amount: true } } },
      });
      const outstanding = open.reduce(
        (sum, invoice) => sum.add(Decimal.max(invoice.total.sub(paidOn(invoice)), ZERO)),
        ZERO,
      );
      return {
        subscription: toSubscriptionInfo(subscription),
        limits: entitledLimits(subscription),
        usage: await measureUsage(tx, tenantId),
        currency: subscription.plan.currency,
        outstandingBalance: money(outstanding),
      };
    });
  }

  /** Plans a business may choose for itself, plus the one it is on. */
  plans(): Promise<PlanInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await tx.subscription.findUnique({
        where: { tenantId },
        select: { planId: true },
      });
      const plans = await tx.subscriptionPlan.findMany({
        where: {
          OR: [{ isActive: true, isPublic: true }, ...(current ? [{ id: current.planId }] : [])],
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      });
      return plans.map(toPlanInfo);
    });
  }

  /**
   * The plans anyone may see, for the public pricing page. Plans are platform
   * records, not a tenant's, so this reads them without a session.
   */
  async publicPlans(): Promise<PlanInfo[]> {
    const plans = await this.platform.client.subscriptionPlan.findMany({
      where: { isActive: true, isPublic: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return plans.map(toPlanInfo);
  }

  /** Whether the prices shown are demo prices. Public, like the plans themselves. */
  async pricingNotice(): Promise<PricingNotice> {
    const { demoPrices } = await loadPlatformSettings(this.platform.client);
    return { demoPrices };
  }

  invoices(): Promise<InvoiceInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const rows = await tx.invoice.findMany({
        where: { tenantId },
        include: invoiceInclude,
        orderBy: [{ issuedAt: 'desc' }, { number: 'desc' }],
        take: 100,
      });
      const now = new Date();
      return rows.map((row) => toInvoiceInfo(row, now));
    });
  }

  async changePlan(principal: Principal, input: ChangePlanInput): Promise<BillingOverview> {
    const tenantId = this.tenantOf(principal);
    await this.platform.client.$transaction(async (tx) => {
      const outcome = await changePlan(tx, tenantId, input, new Date());
      await this.audit.record(tx, {
        action: 'subscription.plan_changed',
        entityType: 'subscription',
        metadata: { planId: input.planId, interval: input.interval, outcome },
      });
    });
    return this.overview();
  }

  /** Sets how many extra main categories the business pays for. */
  async setExtraCategories(
    principal: Principal,
    input: ExtraCategoriesInput,
  ): Promise<BillingOverview> {
    const tenantId = this.tenantOf(principal);
    await this.platform.client.$transaction(async (tx) => {
      const { outcome, invoiceId } = await setExtraCategories(
        tx,
        tenantId,
        input.count,
        new Date(),
      );
      if (outcome === 'UNCHANGED') return;
      await this.audit.record(tx, {
        action: 'subscription.extra_categories_changed',
        entityType: 'subscription',
        metadata: { count: input.count, outcome, invoiceId },
      });
    });
    return this.overview();
  }

  async cancelPendingChange(principal: Principal): Promise<BillingOverview> {
    const tenantId = this.tenantOf(principal);
    await this.platform.client.$transaction(async (tx) => {
      await cancelPendingChange(tx, tenantId);
      await this.audit.record(tx, {
        action: 'subscription.pending_change_cancelled',
        entityType: 'subscription',
      });
    });
    return this.overview();
  }

  async setCancel(principal: Principal, cancel: boolean): Promise<BillingOverview> {
    const tenantId = this.tenantOf(principal);
    await this.platform.client.$transaction(async (tx) => {
      await setCancelAtPeriodEnd(tx, tenantId, cancel);
      await this.audit.record(tx, {
        action: cancel ? 'subscription.cancel_requested' : 'subscription.resumed',
        entityType: 'subscription',
      });
    });
    return this.overview();
  }

  private tenantOf(principal: Principal): string {
    // The guard has already required a tenant; this keeps the type honest.
    if (!principal.tenantId) {
      throw new AppException(403, 'NO_TENANT_CONTEXT', 'No business is selected for this session.');
    }
    return principal.tenantId;
  }
}
