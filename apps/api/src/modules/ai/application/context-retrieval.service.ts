import { Injectable } from '@nestjs/common';
import type {
  AvailabilityInfo,
  BookingsReport,
  BusinessHours,
  DashboardMetrics,
  FinanceSummary,
  InventoryReport,
  MaintenanceReport,
  OverdueRentalRow,
  UtilizationRow,
} from '@rentflow/types';
import type { ReportQuery } from '@rentflow/validation';
import { TenantDb } from '../../../common/database/tenant-db.service.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AvailabilityService } from '../../bookings/application/availability.service.js';
import { customerName } from '../../customers/application/customers.service.js';
import { FinanceReportsService } from '../../payments/application/finance-reports.service.js';
import { addLocalDays, fromLocal, toLocal } from '../../pricing/domain/zoned-time.js';
import { ReportsService } from '../../reports/application/reports.service.js';
import type { DetectedPeriod, Detection } from '../domain/intent-detector.js';

/** The longest period a report covers. A longer one asked for is cut to its latest part. */
const MAX_DAYS = 366;
/** Branches checked for one availability question. */
const MAX_BRANCHES = 5;

export interface BookingFound {
  id: string;
  reference: string;
  status: string;
  customerName: string;
  branchName: string;
  startsAt: Date;
  endsAt: Date;
  items: { name: string; quantity: number }[];
  cancellationReason: string;
}

/** The records an answer is written from. Nothing here is made up or estimated. */
export type AiContext =
  | { kind: 'greeting' | 'unknown' }
  | { kind: 'how_to'; topic: string | null }
  | {
      kind: 'summary';
      dashboard: DashboardMetrics;
      /** Asked for as a brief: laid out by what needs doing, to be read aloud. */
      brief?: boolean;
      partOfDay?: 'morning' | 'afternoon' | 'evening';
    }
  | { kind: 'overdue'; rows: OverdueRentalRow[] }
  | { kind: 'booking_status'; reference: string | null; booking: BookingFound | null }
  | {
      kind: 'availability';
      period: DetectedPeriod;
      product: { id: string; name: string } | null;
      /** Names to offer when the question named no product. */
      products: string[];
      results: AvailabilityInfo[];
    }
  | { kind: 'inventory'; report: InventoryReport }
  | { kind: 'revenue'; period: DetectedPeriod; summary: FinanceSummary }
  | {
      kind: 'usage';
      intent: 'pricing' | 'utilization';
      period: DetectedPeriod;
      rows: UtilizationRow[];
    }
  | { kind: 'demand'; period: DetectedPeriod; bookings: BookingsReport; rows: UtilizationRow[] }
  | { kind: 'maintenance'; period: DetectedPeriod; report: MaintenanceReport }
  | {
      kind: 'faq';
      topic: string | null;
      business: {
        name: string;
        hours: BusinessHours;
        bookingPolicy: string;
        rentalPolicy: string;
        cancellationPolicy: string;
        paymentInstructions: string;
        contactEmail: string;
        contactPhone: string;
        address: string;
      };
    };

export interface Retrieved {
  context: AiContext;
  timezone: string;
  currency: string;
}

const words = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3);

/**
 * How well a product's name matches a question: the whole name counts most,
 * then each of its words (a trailing "s" is ignored, so "tents" finds "Tent").
 */
export function matchProduct<P extends { name: string }>(message: string, products: P[]): P | null {
  const text = message.toLowerCase();
  const asked = new Set(words(message).map((word) => word.replace(/s$/, '')));
  let best: { product: P; score: number } | null = null;
  for (const product of products) {
    const name = product.name.toLowerCase().trim();
    if (!name) continue;
    const parts = words(name).map((word) => word.replace(/s$/, ''));
    const hits = parts.filter((part) => asked.has(part)).length;
    const score = text.includes(name)
      ? 100 + name.length
      : parts.length > 0
        ? hits / parts.length
        : 0;
    if (score > 0 && (!best || score > best.score)) best = { product, score };
  }
  // Half of a name's words, at least, or it is a coincidence.
  return best && best.score >= 0.5 ? best.product : null;
}

/**
 * Fetches what an answer needs, through the same services the screens use and
 * as the person asking: their business, their branches, nothing more.
 */
@Injectable()
export class ContextRetrievalService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly reports: ReportsService,
    private readonly finance: FinanceReportsService,
    private readonly availability: AvailabilityService,
  ) {}

  /** The business's local date, for reading words like "today" and "this week". */
  place(now: Date): Promise<{ timezone: string; currency: string; today: string }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { timezone: true, currency: true },
      });
      return { ...tenant, today: toLocal(now, tenant.timezone).date };
    });
  }

  async retrieve(
    principal: Principal,
    message: string,
    detection: Detection,
    place: { timezone: string; today: string },
    now: Date,
  ): Promise<AiContext> {
    const lastDays = (days: number, label: string): DetectedPeriod => ({
      from: addLocalDays(place.today, -(days - 1)),
      to: place.today,
      label,
    });
    const asked = detection.period ? this.fit(detection.period) : null;
    const query = (period: DetectedPeriod): ReportQuery => ({ from: period.from, to: period.to });

    switch (detection.intent) {
      case 'greeting':
      case 'unknown':
        return { kind: detection.intent };
      case 'how_to':
        return { kind: 'how_to', topic: detection.topic };
      case 'summary':
        return {
          kind: 'summary',
          dashboard: await this.reports.dashboard(principal, now),
          brief: detection.topic === 'brief',
          partOfDay: partOfDay(now, place.timezone),
        };
      case 'overdue':
        return {
          kind: 'overdue',
          rows: await this.reports.scoped(principal, query(lastDays(1, 'today')), (tx, c) =>
            this.reports.overdueNow(tx, c, now, 20),
          ),
        };
      case 'booking_status':
        return {
          kind: 'booking_status',
          reference: detection.reference,
          booking: detection.reference ? await this.booking(principal, detection.reference) : null,
        };
      case 'availability':
        return this.availabilityOf(
          principal,
          message,
          asked ?? { from: place.today, to: place.today, label: 'today' },
          place.timezone,
          now,
        );
      case 'inventory':
        return {
          kind: 'inventory',
          report: await this.reports.inventory(
            principal,
            query(lastDays(30, 'in the last 30 days')),
          ),
        };
      case 'revenue': {
        const period = asked ?? {
          from: `${place.today.slice(0, 8)}01`,
          to: place.today,
          label: 'this month so far',
        };
        return {
          kind: 'revenue',
          period,
          summary: await this.finance.summary(principal, { from: period.from, to: period.to }),
        };
      }
      case 'pricing':
      case 'utilization': {
        const period = asked ?? lastDays(30, 'in the last 30 days');
        return {
          kind: 'usage',
          intent: detection.intent,
          period,
          rows: await this.reports.scoped(principal, query(period), (tx, c) =>
            this.reports.utilizationRows(tx, c),
          ),
        };
      }
      case 'demand': {
        const period = asked ?? lastDays(30, 'in the last 30 days');
        return {
          kind: 'demand',
          period,
          bookings: await this.reports.bookings(principal, query(period)),
          rows: await this.reports.scoped(principal, query(period), (tx, c) =>
            this.reports.utilizationRows(tx, c),
          ),
        };
      }
      case 'maintenance': {
        const period = asked ?? lastDays(30, 'in the last 30 days');
        return {
          kind: 'maintenance',
          period,
          report: await this.reports.maintenance(principal, query(period), now),
        };
      }
      case 'faq':
        return this.business(detection.topic);
    }
  }

  /** Cuts a period to the longest a report covers, keeping its latest days. */
  private fit(period: DetectedPeriod): DetectedPeriod {
    const days = (Date.parse(period.to) - Date.parse(period.from)) / 86_400_000 + 1;
    if (days <= MAX_DAYS) return period;
    const from = addLocalDays(period.to, -(MAX_DAYS - 1));
    return { from, to: period.to, label: `from ${from} to ${period.to}` };
  }

  /** One booking by its reference, if it is at a branch this person works at. */
  private booking(principal: Principal, reference: string): Promise<BookingFound | null> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const row = await tx.booking.findFirst({
        where: {
          tenantId,
          reference,
          status: { not: 'DRAFT' },
          ...(principal.branchIds === null ? {} : { branchId: { in: [...principal.branchIds] } }),
        },
        select: {
          id: true,
          reference: true,
          status: true,
          startsAt: true,
          endsAt: true,
          cancellationReason: true,
          branch: { select: { name: true } },
          customer: {
            select: { type: true, firstName: true, lastName: true, companyName: true },
          },
          items: { select: { quantity: true, product: { select: { name: true } } } },
        },
      });
      if (!row) return null;
      return {
        id: row.id,
        reference: row.reference,
        status: row.status,
        customerName: customerName(row.customer),
        branchName: row.branch.name,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        items: row.items.map((item) => ({ name: item.product.name, quantity: item.quantity })),
        cancellationReason: row.cancellationReason,
      };
    });
  }

  private async availabilityOf(
    principal: Principal,
    message: string,
    period: DetectedPeriod,
    timezone: string,
    now: Date,
  ): Promise<AiContext> {
    const { products, branches } = await this.tenantDb.run(async (tx, tenantId) => ({
      products: await tx.rentalProduct.findMany({
        where: { tenantId, status: 'ACTIVE' },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
        take: 500,
      }),
      branches: await tx.branch.findMany({
        where: {
          tenantId,
          status: 'ACTIVE',
          ...(principal.branchIds === null ? {} : { id: { in: [...principal.branchIds] } }),
        },
        select: { id: true },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
        take: MAX_BRANCHES,
      }),
    }));
    const product = matchProduct(message, products);
    if (!product) {
      return {
        kind: 'availability',
        period,
        product: null,
        products: products.slice(0, 8).map((row) => row.name),
        results: [],
      };
    }
    const startsAt = new Date(fromLocal(period.from, 0, timezone)).toISOString();
    const endsAt = new Date(fromLocal(addLocalDays(period.to, 1), 0, timezone)).toISOString();
    const results: AvailabilityInfo[] = [];
    for (const branch of branches) {
      results.push(
        await this.availability.check(
          principal,
          { productId: product.id, branchId: branch.id, startsAt, endsAt, quantity: 1 },
          now,
        ),
      );
    }
    return { kind: 'availability', period, product, products: [], results };
  }

  private business(topic: string | null): Promise<AiContext> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { name: true },
      });
      const settings = await tx.businessSettings.findUnique({ where: { tenantId } });
      return {
        kind: 'faq',
        topic,
        business: {
          name: tenant.name,
          hours: (settings?.businessHours ?? {}) as BusinessHours,
          bookingPolicy: settings?.bookingPolicy ?? '',
          rentalPolicy: settings?.rentalPolicy ?? '',
          cancellationPolicy: settings?.cancellationPolicy ?? '',
          paymentInstructions: settings?.paymentInstructions ?? '',
          contactEmail: settings?.contactEmail ?? '',
          contactPhone: settings?.contactPhone ?? '',
          address: [settings?.addressLine, settings?.city, settings?.province]
            .filter((part) => part && part.trim())
            .join(', '),
        },
      };
    });
  }
}

/** Morning until noon, afternoon until six, then evening, by the business's own clock. */
export function partOfDay(now: Date, timezone: string): 'morning' | 'afternoon' | 'evening' {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: timezone })
      .formatToParts(now)
      .find((part) => part.type === 'hour')?.value ?? 0,
  );
  return hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
}
