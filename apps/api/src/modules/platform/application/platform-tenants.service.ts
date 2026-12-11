import { Injectable } from '@nestjs/common';
import {
  addDays,
  adminSetSubscription,
  entitledLimits,
  invoiceInclude,
  measureUsage,
  subscriptionInclude,
  toInvoiceInfo,
  toSubscriptionInfo,
  type Prisma,
} from '@rentflow/database';
import {
  ErrorCodes,
  SaasErrorCodes,
  type PaginationMeta,
  type PlatformTenantDetail,
  type PlatformTenantSummary,
  type TenantStatus,
} from '@rentflow/types';
import {
  totalPages,
  type AdminSubscriptionInput,
  type PlatformTenantQuery,
} from '@rentflow/validation';
import { PlatformPrismaService } from '../../../common/database/platform-prisma.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { MailService } from '../../mail/mail.service.js';
import { tenantStatusEmail } from '../../mail/mail.templates.js';

const summarySelect = {
  id: true,
  slug: true,
  name: true,
  status: true,
  createdAt: true,
  subscription: { select: { status: true, plan: { select: { key: true, name: true } } } },
  _count: { select: { memberships: true } },
} as const satisfies Prisma.TenantSelect;

type SummaryRow = Prisma.TenantGetPayload<{ select: typeof summarySelect }>;

export const toTenantSummary = (row: SummaryRow): PlatformTenantSummary => ({
  id: row.id,
  slug: row.slug,
  name: row.name,
  status: row.status,
  createdAt: row.createdAt.toISOString(),
  plan: row.subscription?.plan ?? null,
  subscriptionStatus: row.subscription?.status ?? null,
  members: row._count.memberships,
});

const notFound = () => new AppException(404, ErrorCodes.NOT_FOUND, 'That business was not found.');
const invalidState = (message: string) =>
  new AppException(409, SaasErrorCodes.INVALID_STATE, message);

/** Platform administration of tenants. Uses the platform connection: it spans tenants by design. */
@Injectable()
export class PlatformTenantsService {
  constructor(
    private readonly platform: PlatformPrismaService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
  ) {}

  private get db() {
    return this.platform.client;
  }

  async list(
    query: PlatformTenantQuery,
  ): Promise<{ items: PlatformTenantSummary[]; pagination: PaginationMeta }> {
    const where: Prisma.TenantWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: 'insensitive' } },
              { slug: { contains: query.q.toLowerCase() } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.db.tenant.count({ where }),
      this.db.tenant.findMany({
        where,
        select: summarySelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return {
      items: rows.map(toTenantSummary),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: totalPages(total, query.pageSize),
      },
    };
  }

  async get(id: string): Promise<PlatformTenantDetail> {
    const tenant = await this.db.tenant.findUnique({
      where: { id },
      select: {
        ...summarySelect,
        currency: true,
        timezone: true,
        approvedAt: true,
        suspendedAt: true,
        suspensionReason: true,
        archivedAt: true,
        subscription: { include: subscriptionInclude },
      },
    });
    if (!tenant) throw notFound();
    const [owners, usage, invoices] = await Promise.all([
      this.ownerUsers(id),
      measureUsage(this.db, id),
      this.db.invoice.findMany({
        where: { tenantId: id },
        include: invoiceInclude,
        orderBy: [{ issuedAt: 'desc' }, { number: 'desc' }],
        take: 10,
      }),
    ]);
    const now = new Date();
    return {
      id: tenant.id,
      slug: tenant.slug,
      name: tenant.name,
      status: tenant.status,
      createdAt: tenant.createdAt.toISOString(),
      plan: tenant.subscription
        ? { key: tenant.subscription.plan.key, name: tenant.subscription.plan.name }
        : null,
      subscriptionStatus: tenant.subscription?.status ?? null,
      members: tenant._count.memberships,
      currency: tenant.currency,
      timezone: tenant.timezone,
      approvedAt: tenant.approvedAt?.toISOString() ?? null,
      suspendedAt: tenant.suspendedAt?.toISOString() ?? null,
      suspensionReason: tenant.suspensionReason,
      archivedAt: tenant.archivedAt?.toISOString() ?? null,
      owners: owners.map((owner) => ({
        name: `${owner.firstName} ${owner.lastName}`.trim(),
        email: owner.email,
      })),
      subscription: tenant.subscription ? toSubscriptionInfo(tenant.subscription) : null,
      limits: tenant.subscription ? entitledLimits(tenant.subscription) : null,
      usage,
      invoices: invoices.map((invoice) => toInvoiceInfo(invoice, now)),
    };
  }

  /** Approves a business that was waiting. Its trial starts now, not when it registered. */
  async approve(id: string): Promise<PlatformTenantDetail> {
    const now = new Date();
    await this.transition(id, ['PENDING'], 'tenant.approved', async (tx) => {
      await tx.tenant.update({ where: { id }, data: { status: 'ACTIVE', approvedAt: now } });
      const subscription = await tx.subscription.findUnique({
        where: { tenantId: id },
        include: { plan: { select: { trialDays: true } } },
      });
      if (subscription?.status === 'TRIALING') {
        const trialEndsAt = addDays(now, subscription.plan.trialDays);
        await tx.subscription.update({
          where: { id: subscription.id },
          data: { currentPeriodStart: now, currentPeriodEnd: trialEndsAt, trialEndsAt },
        });
      }
    });
    await this.notifyOwners(id, 'APPROVED');
    return this.get(id);
  }

  async suspend(id: string, reason: string): Promise<PlatformTenantDetail> {
    await this.transition(
      id,
      ['ACTIVE'],
      'tenant.suspended',
      (tx) =>
        tx.tenant.update({
          where: { id },
          data: { status: 'SUSPENDED', suspendedAt: new Date(), suspensionReason: reason },
        }),
      { reason },
    );
    await this.notifyOwners(id, 'SUSPENDED', reason);
    return this.get(id);
  }

  async reactivate(id: string): Promise<PlatformTenantDetail> {
    await this.transition(id, ['SUSPENDED'], 'tenant.reactivated', (tx) =>
      tx.tenant.update({
        where: { id },
        data: { status: 'ACTIVE', suspendedAt: null, suspensionReason: null },
      }),
    );
    await this.notifyOwners(id, 'REACTIVATED');
    return this.get(id);
  }

  /** Lockout until an administrator restores the business. Data is kept; the subscription stops billing. */
  async archive(id: string): Promise<PlatformTenantDetail> {
    const now = new Date();
    await this.transition(id, ['PENDING', 'ACTIVE', 'SUSPENDED'], 'tenant.archived', async (tx) => {
      await tx.tenant.update({ where: { id }, data: { status: 'ARCHIVED', archivedAt: now } });
      await tx.subscription.updateMany({
        where: { tenantId: id, status: { in: ['TRIALING', 'ACTIVE', 'PAST_DUE'] } },
        data: { status: 'CANCELLED', cancelledAt: now },
      });
      await tx.session.updateMany({
        where: { tenantId: id, revokedAt: null },
        data: { tenantId: null },
      });
    });
    return this.get(id);
  }

  /**
   * Brings an archived business back. Its data was kept; its subscription is
   * left as it was (ended, or locked on an unpaid trial), so the business is
   * read-only until an invoice is paid or an administrator sets a subscription.
   */
  async restore(id: string): Promise<PlatformTenantDetail> {
    const now = new Date();
    await this.transition(id, ['ARCHIVED'], 'tenant.restored', async (tx) => {
      await tx.tenant.update({ where: { id }, data: { status: 'ACTIVE', archivedAt: null } });
      // An unpaid trial gets its days before archiving again, counted from now;
      // otherwise the next billing cycle would archive it straight back.
      await tx.subscription.updateMany({
        where: { tenantId: id, status: 'EXPIRED', trialEndsAt: { not: null } },
        data: { trialEndsAt: now },
      });
    });
    return this.get(id);
  }

  async setSubscription(id: string, input: AdminSubscriptionInput): Promise<PlatformTenantDetail> {
    await this.db.$transaction(async (tx) => {
      if (!(await tx.tenant.findUnique({ where: { id }, select: { id: true } }))) throw notFound();
      await adminSetSubscription(
        tx,
        id,
        { ...input, trialEndsAt: input.trialEndsAt ? new Date(input.trialEndsAt) : null },
        new Date(),
      );
      await this.audit.record(tx, {
        tenantId: id,
        action: 'subscription.set_by_admin',
        entityType: 'subscription',
        metadata: { ...input },
      });
    });
    return this.get(id);
  }

  /** Changes status only from an allowed state, under a row lock, with its audit entry. */
  private async transition(
    id: string,
    from: TenantStatus[],
    action: string,
    change: (tx: Prisma.TransactionClient) => Promise<unknown>,
    metadata: Prisma.InputJsonObject = {},
  ): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ status: TenantStatus }[]>`
        SELECT status FROM tenants WHERE id = ${id}::uuid FOR UPDATE`;
      const current = rows[0];
      if (!current) throw notFound();
      if (!from.includes(current.status)) {
        throw invalidState(
          `This business is ${current.status.toLowerCase()}, so this cannot be done.`,
        );
      }
      await change(tx);
      await this.audit.record(tx, {
        tenantId: id,
        action,
        entityType: 'tenant',
        entityId: id,
        metadata: { from: current.status, ...metadata },
      });
    });
  }

  private ownerUsers(tenantId: string) {
    return this.db.user.findMany({
      where: {
        status: 'ACTIVE',
        memberships: {
          some: {
            tenantId,
            status: 'ACTIVE',
            roles: { some: { role: { key: 'TENANT_OWNER', isSystem: true } } },
          },
        },
      },
      select: { email: true, firstName: true, lastName: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  private async notifyOwners(
    tenantId: string,
    status: 'APPROVED' | 'SUSPENDED' | 'REACTIVATED',
    reason?: string,
  ): Promise<void> {
    const tenant = await this.db.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true },
    });
    if (!tenant) return;
    const message = tenantStatusEmail({
      tenantName: tenant.name,
      status,
      reason,
      url: `${this.mail.appUrl}/login`,
    });
    for (const owner of await this.ownerUsers(tenantId)) {
      await this.mail.send({ to: owner.email, ...message });
    }
  }
}
