import { Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import type {
  AiFact,
  AiRecommendationInfo,
  AiRecommendationKind,
  PermissionKey,
} from '@rentflow/types';
import type {
  AiRecommendationQuery,
  AiRecommendationResolveInput,
  ReportQuery,
} from '@rentflow/validation';
import { TenantDb } from '../../../common/database/tenant-db.service.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { conflict, notFound } from '../../catalog/application/catalog.support.js';
import { addLocalDays, toLocal } from '../../pricing/domain/zoned-time.js';
import { ReportsService } from '../../reports/application/reports.service.js';
import { pricingFindings, REPEAT_REPAIRS } from '../domain/rule-engine.js';

/** The permission each kind of suggestion needs, to be worked out and to be seen. */
export const RECOMMENDATION_PERMISSIONS: Record<AiRecommendationKind, PermissionKey> = {
  pricing_raise: 'pricing.read',
  pricing_lower: 'pricing.read',
  underused_product: 'inventory.read',
  overdue_rentals: 'rentals.read',
  maintenance_repeat: 'maintenance.read',
  maintenance_overdue: 'maintenance.read',
  pending_bookings: 'bookings.read',
};

/** How many branches one refresh works through for a person limited to branches. */
const MAX_BRANCHES = 10;
/** Suggestions of one kind kept per scope, strongest first. */
const PER_KIND = 3;

interface Found {
  kind: AiRecommendationKind;
  /** What it is about: a product, a unit, or "all". */
  subject: string;
  title: string;
  detail: string;
  facts: AiFact[];
  link: string;
}

const info = (row: {
  id: string;
  kind: string;
  title: string;
  detail: string;
  data: unknown;
  link: string;
  status: 'OPEN' | 'DISMISSED' | 'DONE';
  createdAt: Date;
}): AiRecommendationInfo => ({
  id: row.id,
  kind: row.kind as AiRecommendationKind,
  title: row.title,
  detail: row.detail,
  facts: ((row.data ?? {}) as { facts?: AiFact[] }).facts ?? [],
  link: row.link,
  status: row.status,
  createdAt: row.createdAt.toISOString(),
});

const plural = (count: number, one: string): string => `${count} ${count === 1 ? one : `${one}s`}`;

/**
 * Suggestions worked out from the business's own records by fixed rules. They
 * are advice: each links to the screen where a person can act, and nothing is
 * changed here beyond marking a suggestion dismissed or done.
 *
 * A suggestion covers either the whole business or one branch. People limited
 * to branches work out and see only their branches' suggestions; everyone else
 * works out and sees the business-wide ones.
 */
@Injectable()
export class RecommendationService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly reports: ReportsService,
    private readonly audit: AuditService,
  ) {}

  private kindsFor(principal: Principal): AiRecommendationKind[] {
    return (Object.keys(RECOMMENDATION_PERMISSIONS) as AiRecommendationKind[]).filter((kind) =>
      principal.permissions.has(RECOMMENDATION_PERMISSIONS[kind]),
    );
  }

  private visible(principal: Principal, tenantId: string): Prisma.AiRecommendationWhereInput {
    return {
      tenantId,
      kind: { in: this.kindsFor(principal) },
      branchId: principal.branchIds === null ? null : { in: [...principal.branchIds] },
    };
  }

  list(principal: Principal, query: AiRecommendationQuery): Promise<AiRecommendationInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const rows = await tx.aiRecommendation.findMany({
        where: { ...this.visible(principal, tenantId), status: query.status },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 100,
      });
      return rows.map(info);
    });
  }

  /**
   * Works the suggestions out again from the records as they are now, as the
   * person asking and only for the kinds their role covers. Open suggestions
   * that no longer hold are removed; ones already dismissed or done stay so.
   */
  async refresh(principal: Principal, now = new Date()): Promise<AiRecommendationInfo[]> {
    const kinds = this.kindsFor(principal);
    const scopes: (string | null)[] =
      principal.branchIds === null ? [null] : principal.branchIds.slice(0, MAX_BRANCHES);
    // "The last 30 days" and "this month" are the business's own days, not UTC's: in a
    // timezone ahead of UTC the early hours of a day would otherwise be left out.
    const today = await this.tenantDb.run(async (tx, tenantId) => {
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { timezone: true },
      });
      return toLocal(now, tenant.timezone).date;
    });
    for (const branchId of scopes) {
      const found = await this.find(principal, kinds, branchId, now, today);
      await this.store(kinds, branchId, found, today);
    }
    return this.list(principal, { status: 'OPEN' });
  }

  private find(
    principal: Principal,
    kinds: AiRecommendationKind[],
    branchId: string | null,
    now: Date,
    /** The date in the business's timezone. */
    today: string,
  ): Promise<Found[]> {
    const wants = (kind: AiRecommendationKind) => kinds.includes(kind);
    const window = (days: number): ReportQuery => ({
      from: addLocalDays(today, -(days - 1)),
      to: today,
      ...(branchId ? { branchId } : {}),
    });
    return this.reports
      .scoped(principal, window(30), async (tx, c) => {
        const found: Found[] = [];
        const inBranch = c.branches === null ? {} : { branchId: { in: c.branches } };

        if (wants('pricing_raise') || wants('pricing_lower') || wants('underused_product')) {
          const rows = (await this.reports.utilizationRows(tx, c)).filter((row) => row.units > 0);
          const findings = pricingFindings(rows);
          if (wants('pricing_raise')) {
            for (const finding of findings
              .filter((f) => f.direction === 'raise')
              .slice(0, PER_KIND)) {
              found.push({
                kind: 'pricing_raise',
                subject: finding.productId,
                title: `${finding.productName} is in strong demand`,
                detail: `${finding.reason} ${finding.suggestion}`,
                facts: [
                  { label: 'Booked', value: `${finding.utilizationPercent}% of the last 30 days` },
                  { label: 'Bookings', value: String(finding.bookings) },
                  { label: 'Units', value: String(finding.units) },
                ],
                link: '/app/pricing',
              });
            }
          }
          if (wants('pricing_lower')) {
            for (const finding of findings
              .filter((f) => f.direction === 'lower' && f.bookings > 0)
              .slice(0, PER_KIND)) {
              found.push({
                kind: 'pricing_lower',
                subject: finding.productId,
                title: `${finding.productName} is booked only now and then`,
                detail: `${finding.reason} ${finding.suggestion}`,
                facts: [
                  { label: 'Booked', value: `${finding.utilizationPercent}% of the last 30 days` },
                  { label: 'Bookings', value: String(finding.bookings) },
                  { label: 'Units', value: String(finding.units) },
                ],
                link: '/app/pricing',
              });
            }
          }
          if (wants('underused_product')) {
            for (const row of rows.filter((r) => r.bookings === 0).slice(0, PER_KIND)) {
              found.push({
                kind: 'underused_product',
                subject: row.productId,
                title: `${row.productName} had no bookings in 30 days`,
                detail: `${plural(row.units, 'unit')} of ${row.productName} ${row.units === 1 ? 'was' : 'were'} not booked at all in the last 30 days. Check that it is listed and priced as you intend, or consider moving or retiring units.`,
                facts: [
                  { label: 'Units', value: String(row.units) },
                  { label: 'Bookings in 30 days', value: '0' },
                ],
                link: '/app/reports',
              });
            }
          }
        }

        if (wants('overdue_rentals')) {
          const overdue = await tx.rental.count({
            where: { tenantId: c.tenantId, status: 'ACTIVE', dueAt: { lt: now }, ...inBranch },
          });
          if (overdue > 0) {
            found.push({
              kind: 'overdue_rentals',
              subject: 'all',
              title: `${plural(overdue, 'rental')} overdue`,
              detail: `${plural(overdue, 'rental')} ${overdue === 1 ? 'is' : 'are'} past the time due back. Contact the customers, and record each return as it happens so late fees are worked out.`,
              facts: [{ label: 'Overdue now', value: String(overdue) }],
              link: '/app/rentals',
            });
          }
        }

        if (wants('pending_bookings')) {
          const pending = await tx.booking.count({
            where: { tenantId: c.tenantId, status: 'PENDING', ...inBranch },
          });
          if (pending > 0) {
            found.push({
              kind: 'pending_bookings',
              subject: 'all',
              title: `${plural(pending, 'booking')} waiting to be confirmed`,
              detail: `${plural(pending, 'booking')} ${pending === 1 ? 'is' : 'are'} pending. Pending bookings hold their units until they are confirmed, rejected, or expire.`,
              facts: [{ label: 'Pending now', value: String(pending) }],
              link: '/app/bookings',
            });
          }
        }

        if (wants('maintenance_overdue')) {
          const late = await tx.maintenanceWorkOrder.count({
            where: {
              tenantId: c.tenantId,
              status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
              plannedEnd: { lt: now },
              ...inBranch,
            },
          });
          if (late > 0) {
            found.push({
              kind: 'maintenance_overdue',
              subject: 'all',
              title: `${plural(late, 'work order')} past the planned finish`,
              detail: `${plural(late, 'work order')} ${late === 1 ? 'is' : 'are'} still open after the planned finish. Units marked out of service stay unbookable until the work is completed or rescheduled.`,
              facts: [{ label: 'Past planned finish', value: String(late) }],
              link: '/app/maintenance',
            });
          }
        }
        return found;
      })
      .then(async (found) => {
        if (!wants('maintenance_repeat')) return found;
        const repeats = await this.reports.scoped(principal, window(90), (tx, c) =>
          this.reports.maintenanceUnits(tx, c, 50),
        );
        for (const unit of repeats
          .filter((row) => Number(row.orders) >= REPEAT_REPAIRS)
          .slice(0, PER_KIND)) {
          found.push({
            kind: 'maintenance_repeat',
            subject: unit.id,
            title: `${unit.label} keeps needing work`,
            detail: `${unit.label} (${unit.product}) had ${Number(unit.orders)} work orders in the last 90 days, costing ${unit.cost?.toFixed(2) ?? '0.00'}. Consider a fuller repair, a preventive schedule, or replacing it.`,
            facts: [
              { label: 'Work orders in 90 days', value: String(Number(unit.orders)) },
              { label: 'Cost', value: unit.cost?.toFixed(2) ?? '0.00' },
            ],
            link: '/app/maintenance',
          });
        }
        return found;
      });
  }

  private store(
    kinds: AiRecommendationKind[],
    branchId: string | null,
    found: Found[],
    /** The date in the business's timezone. */
    today: string,
  ): Promise<void> {
    // The month is part of the key, so a suggestion dismissed this month can come back next month.
    const month = today.slice(0, 7);
    const keyOf = (item: Found) => `${item.kind}:${branchId ?? 'all'}:${item.subject}:${month}`;
    return this.tenantDb.run(async (tx, tenantId) => {
      const keys = found.map(keyOf);
      await tx.aiRecommendation.deleteMany({
        where: {
          tenantId,
          branchId,
          status: 'OPEN',
          kind: { in: kinds },
          dedupeKey: { notIn: keys },
        },
      });
      for (const item of found) {
        const dedupeKey = keyOf(item);
        const data = { facts: item.facts } as unknown as Prisma.InputJsonValue;
        const existing = await tx.aiRecommendation.findUnique({
          where: { tenantId_dedupeKey: { tenantId, dedupeKey } },
          select: { id: true, status: true },
        });
        if (!existing) {
          await tx.aiRecommendation.create({
            data: {
              tenantId,
              kind: item.kind,
              permission: RECOMMENDATION_PERMISSIONS[item.kind],
              title: item.title,
              detail: item.detail,
              data,
              link: item.link,
              branchId,
              dedupeKey,
            },
          });
        } else if (existing.status === 'OPEN') {
          await tx.aiRecommendation.update({
            where: { id: existing.id },
            data: { title: item.title, detail: item.detail, data },
          });
        }
      }
    });
  }

  resolve(
    principal: Principal,
    id: string,
    input: AiRecommendationResolveInput,
  ): Promise<AiRecommendationInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const row = await tx.aiRecommendation.findFirst({
        where: { ...this.visible(principal, tenantId), id },
        select: { id: true, status: true, kind: true },
      });
      if (!row) throw notFound('suggestion');
      if (row.status !== 'OPEN') throw conflict('That suggestion was already dealt with.');
      const saved = await tx.aiRecommendation.update({
        where: { id: row.id },
        data: { status: input.status, resolvedById: principal.userId, resolvedAt: new Date() },
      });
      await this.audit.record(tx, {
        action: 'ai.recommendation.resolved',
        entityType: 'ai_recommendation',
        entityId: row.id,
        metadata: { kind: row.kind, status: input.status },
      });
      return info(saved);
    });
  }
}
