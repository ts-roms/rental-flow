import { Inject, Injectable } from '@nestjs/common';
import {
  Decimal,
  ZERO,
  billingNotices,
  raiseBillingNotifications,
  invoiceInclude,
  loadPlatformSettings,
  money,
  monthlyEquivalent,
  paidOn,
  recordPayment,
  runBillingCycle,
  savePlatformSettings,
  settleAfterInvoiceChange,
  toInvoiceInfo,
  toPlanInfo,
  voidInvoice,
  type Prisma,
} from '@rentflow/database';
import {
  ErrorCodes,
  type BillingCycleResult,
  type InvoiceInfo,
  type PaginationMeta,
  type PlanInfo,
  type PlatformDashboard,
  type PlatformSettings,
  type SubscriptionStatus,
  type TenantStatus,
} from '@rentflow/types';
import {
  totalPages,
  type PlanInput,
  type PlatformInvoiceQuery,
  type PlatformSettingsInput,
  type RecordPaymentInput,
  type VoidInvoiceInput,
} from '@rentflow/validation';
import { ENV, type ApiEnv } from '../../../common/config/config.module.js';
import { StorageDeletionService } from '../../../common/storage/storage-deletion.service.js';
import { PlatformPrismaService } from '../../../common/database/platform-prisma.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { isUniqueViolation } from '../../auth/infrastructure/identity.repository.js';
import { MailService } from '../../mail/mail.service.js';
import { toTenantSummary } from './platform-tenants.service.js';

const invalid = (path: string, message: string) =>
  new AppException(422, ErrorCodes.VALIDATION_FAILED, 'The request is invalid.', [
    { path, message },
  ]);

const planData = (input: PlanInput) => ({
  name: input.name,
  description: input.description,
  currency: input.currency,
  monthlyPrice: input.monthlyPrice === null ? null : new Decimal(input.monthlyPrice),
  annualPrice: input.annualPrice === null ? null : new Decimal(input.annualPrice),
  trialDays: input.trialDays,
  maxUsers: input.maxUsers,
  maxBranches: input.maxBranches,
  maxStorageMb: input.maxStorageMb,
  maxBookingsPerMonth: input.maxBookingsPerMonth,
  maxBusinessTypes: input.maxBusinessTypes,
  features: input.features,
  isPublic: input.isPublic,
  isActive: input.isActive,
  sortOrder: input.sortOrder,
});

/** Plans, invoices, payments, platform settings, and the billing cycle. */
@Injectable()
export class PlatformBillingService {
  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly platform: PlatformPrismaService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly files: StorageDeletionService,
  ) {}

  private get db() {
    return this.platform.client;
  }

  // --- Dashboard ---------------------------------------------------------------

  async dashboard(): Promise<PlatformDashboard> {
    const now = new Date();
    const [tenantGroups, subscriptionGroups, paying, open, recent] = await Promise.all([
      this.db.tenant.groupBy({ by: ['status'], _count: { _all: true } }),
      this.db.subscription.groupBy({
        by: ['status'],
        where: { tenant: { status: { not: 'ARCHIVED' } } },
        _count: { _all: true },
      }),
      this.db.subscription.findMany({
        where: { status: { in: ['ACTIVE', 'PAST_DUE'] }, tenant: { status: 'ACTIVE' } },
        select: { interval: true, plan: true },
      }),
      this.db.invoice.findMany({
        where: { status: 'OPEN' },
        select: {
          total: true,
          dueAt: true,
          currency: true,
          payments: { select: { amount: true } },
        },
      }),
      this.db.tenant.findMany({
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 5,
        select: {
          id: true,
          slug: true,
          name: true,
          status: true,
          createdAt: true,
          subscription: { select: { status: true, plan: { select: { key: true, name: true } } } },
          _count: { select: { memberships: true } },
        },
      }),
    ]);

    // Totals are in the platform currency; anything billed in another is left out.
    const currency = this.env.DEFAULT_CURRENCY;
    const tenants: Record<TenantStatus, number> = {
      PENDING: 0,
      ACTIVE: 0,
      SUSPENDED: 0,
      ARCHIVED: 0,
    };
    for (const group of tenantGroups) tenants[group.status] = group._count._all;
    const subscriptions: Record<SubscriptionStatus, number> = {
      TRIALING: 0,
      ACTIVE: 0,
      PAST_DUE: 0,
      CANCELLED: 0,
      EXPIRED: 0,
    };
    for (const group of subscriptionGroups) subscriptions[group.status] = group._count._all;

    let recurring = ZERO;
    for (const subscription of paying) {
      if (subscription.plan.currency !== currency) continue;
      recurring = recurring.add(
        monthlyEquivalent(subscription.plan, subscription.interval) ?? ZERO,
      );
    }
    const totals = { open: ZERO, overdue: ZERO, openCount: 0, overdueCount: 0 };
    for (const invoice of open) {
      if (invoice.currency !== currency) continue;
      const balance = Decimal.max(invoice.total.sub(paidOn(invoice)), ZERO);
      totals.open = totals.open.add(balance);
      totals.openCount += 1;
      if (invoice.dueAt < now) {
        totals.overdue = totals.overdue.add(balance);
        totals.overdueCount += 1;
      }
    }

    return {
      tenants,
      subscriptions,
      monthlyRecurringRevenue: money(recurring),
      currency,
      openInvoices: { count: totals.openCount, total: money(totals.open) },
      overdueInvoices: { count: totals.overdueCount, total: money(totals.overdue) },
      recentTenants: recent.map(toTenantSummary),
    };
  }

  // --- Plans -------------------------------------------------------------------

  async listPlans(): Promise<PlanInfo[]> {
    const plans = await this.db.subscriptionPlan.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return plans.map(toPlanInfo);
  }

  async createPlan(input: PlanInput): Promise<PlanInfo> {
    try {
      return await this.db.$transaction(async (tx) => {
        const plan = await tx.subscriptionPlan.create({
          data: { key: input.key, ...planData(input) },
        });
        await this.audit.record(tx, {
          tenantId: null,
          action: 'plan.created',
          entityType: 'plan',
          entityId: plan.id,
          metadata: { key: plan.key },
        });
        return toPlanInfo(plan);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw invalid('key', 'Another plan already uses this key');
      throw error;
    }
  }

  /**
   * Changes a plan. Subscribers get new limits and features at once; a new
   * price applies from each subscriber's next invoice. Issued invoices never change.
   */
  async updatePlan(id: string, input: PlanInput): Promise<PlanInfo> {
    return this.db.$transaction(async (tx) => {
      const existing = await tx.subscriptionPlan.findUnique({ where: { id } });
      if (!existing) throw new AppException(404, ErrorCodes.NOT_FOUND, 'That plan was not found.');
      if (input.key !== existing.key) throw invalid('key', 'A plan key cannot be changed');
      const plan = await tx.subscriptionPlan.update({ where: { id }, data: planData(input) });
      await this.audit.record(tx, {
        tenantId: null,
        action: 'plan.updated',
        entityType: 'plan',
        entityId: id,
        metadata: {
          key: plan.key,
          monthlyPrice: input.monthlyPrice,
          annualPrice: input.annualPrice,
          isActive: input.isActive,
          isPublic: input.isPublic,
        },
      });
      return toPlanInfo(plan);
    });
  }

  // --- Invoices and payments -----------------------------------------------------

  async listInvoices(
    query: PlatformInvoiceQuery,
  ): Promise<{ items: InvoiceInfo[]; pagination: PaginationMeta }> {
    const now = new Date();
    const where: Prisma.InvoiceWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.tenantId ? { tenantId: query.tenantId } : {}),
      ...(query.overdue === 'true' ? { status: 'OPEN', dueAt: { lt: now } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.db.invoice.count({ where }),
      this.db.invoice.findMany({
        where,
        include: invoiceInclude,
        orderBy: [{ issuedAt: 'desc' }, { number: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return {
      items: rows.map((row) => toInvoiceInfo(row, now)),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: totalPages(total, query.pageSize),
      },
    };
  }

  async recordPayment(
    principal: Principal,
    invoiceId: string,
    input: RecordPaymentInput,
  ): Promise<InvoiceInfo> {
    const now = new Date();
    const receivedAt = new Date(input.receivedAt);
    if (receivedAt.getTime() > now.getTime() + 5 * 60 * 1000) {
      throw invalid('receivedAt', 'A payment cannot be received in the future');
    }
    await this.db.$transaction(async (tx) => {
      const outcome = await recordPayment(
        tx,
        invoiceId,
        { ...input, receivedAt, recordedById: principal.userId },
        now,
      );
      if (outcome.duplicate) return;
      const reactivated = await settleAfterInvoiceChange(tx, outcome.subscriptionId, now);
      await this.audit.record(tx, {
        tenantId: outcome.tenantId,
        action: 'invoice.payment_recorded',
        entityType: 'invoice',
        entityId: invoiceId,
        metadata: {
          amount: input.amount,
          method: input.method,
          paidInFull: outcome.paidInFull,
          subscriptionReactivated: reactivated,
        },
      });
    });
    return this.invoice(invoiceId);
  }

  async voidInvoice(invoiceId: string, input: VoidInvoiceInput): Promise<InvoiceInfo> {
    const now = new Date();
    await this.db.$transaction(async (tx) => {
      const outcome = await voidInvoice(tx, invoiceId, input.reason, now);
      await settleAfterInvoiceChange(tx, outcome.subscriptionId, now);
      await this.audit.record(tx, {
        tenantId: outcome.tenantId,
        action: 'invoice.voided',
        entityType: 'invoice',
        entityId: invoiceId,
        metadata: { reason: input.reason },
      });
    });
    return this.invoice(invoiceId);
  }

  private async invoice(id: string): Promise<InvoiceInfo> {
    const row = await this.db.invoice.findUnique({ where: { id }, include: invoiceInclude });
    if (!row) throw new AppException(404, ErrorCodes.NOT_FOUND, 'That invoice was not found.');
    return toInvoiceInfo(row);
  }

  // --- Settings ------------------------------------------------------------------

  settings(): Promise<PlatformSettings> {
    return loadPlatformSettings(this.db);
  }

  async updateSettings(input: PlatformSettingsInput): Promise<PlatformSettings> {
    return this.db.$transaction(async (tx) => {
      const plan = await tx.subscriptionPlan.findFirst({
        where: { key: input.defaultPlanKey, isActive: true },
      });
      if (!plan) throw invalid('defaultPlanKey', 'Choose an active plan');
      const settings: PlatformSettings = {
        ...input,
        taxRate: new Decimal(input.taxRate).toFixed(2),
      };
      await savePlatformSettings(tx, settings);
      await this.audit.record(tx, {
        tenantId: null,
        action: 'platform.settings_updated',
        entityType: 'platform_settings',
        metadata: { ...settings },
      });
      return settings;
    });
  }

  // --- Billing cycle ---------------------------------------------------------------

  /** Runs the cycle now. The worker runs the same function on a schedule. */
  async runCycle(): Promise<BillingCycleResult> {
    const { result, events } = await runBillingCycle(this.db);
    for (const notice of await billingNotices(this.db, events)) await this.mail.send(notice);
    await raiseBillingNotifications(this.db, events);
    // A business removed for good leaves its files queued for deletion.
    if (result.trialsPurged > 0) await this.files.drain();
    await this.audit.record(this.db, {
      tenantId: null,
      action: 'billing.cycle_run',
      entityType: 'billing',
      metadata: { ...result },
    });
    return result;
  }
}
