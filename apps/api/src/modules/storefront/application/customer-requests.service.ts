import { Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import type { CustomerRequestInfo, PaginationMeta } from '@rentflow/types';
import {
  totalPages,
  type CustomerRequestAnswerInput,
  type CustomerRequestQuery,
} from '@rentflow/validation';
import { TenantDb } from '../../../common/database/tenant-db.service.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { tenantTimezone } from '../../bookings/application/bookings.support.js';
import { conflict, notFound } from '../../catalog/application/catalog.support.js';
import { customerName } from '../../customers/application/customers.service.js';
import { userNames } from '../../inventory/application/inventory.support.js';
import { toPortalRequest } from './portal.service.js';
import { Notifier } from '../../notifications/application/notifier.service.js';

const include = {
  booking: {
    select: {
      id: true,
      reference: true,
      status: true,
      branchId: true,
      branch: { select: { timezone: true } },
    },
  },
  customer: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      companyName: true,
      type: true,
      email: true,
      phone: true,
    },
  },
} as const;
type Row = Prisma.CustomerRequestGetPayload<{ include: typeof include }>;

/**
 * What customers have asked for through the portal, for staff to answer.
 * Answering changes nothing else: staff cancel, move or extend the booking
 * with the usual tools, then record here what they did.
 */
@Injectable()
export class CustomerRequestsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly notifier: Notifier,
  ) {}

  list(
    principal: Principal,
    query: CustomerRequestQuery,
  ): Promise<{ items: CustomerRequestInfo[]; pagination: PaginationMeta }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const where: Prisma.CustomerRequestWhereInput = {
        tenantId,
        ...this.reach(principal),
        ...(query.status ? { status: query.status } : {}),
        ...(query.type ? { type: query.type } : {}),
        ...(query.bookingId ? { bookingId: query.bookingId } : {}),
        ...(query.customerId ? { customerId: query.customerId } : {}),
      };
      const [total, rows, timezone] = await Promise.all([
        tx.customerRequest.count({ where }),
        tx.customerRequest.findMany({
          where,
          include,
          // Waiting requests first, the longest-waiting at the top.
          orderBy: [{ status: 'asc' }, { createdAt: query.status === 'OPEN' ? 'asc' : 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        tenantTimezone(tx, tenantId),
      ]);
      const names = await userNames(
        tx,
        rows.flatMap((row) => (row.handledById ? [row.handledById] : [])),
      );
      return {
        items: rows.map((row) => toInfo(row, timezone, names)),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: totalPages(total, query.pageSize),
        },
      };
    });
  }

  /** How many requests are waiting, for the navigation badge. */
  openCount(principal: Principal): Promise<{ open: number }> {
    return this.tenantDb.run(async (tx, tenantId) => ({
      open: await tx.customerRequest.count({
        where: { tenantId, status: 'OPEN', ...this.reach(principal) },
      }),
    }));
  }

  answer(
    principal: Principal,
    id: string,
    input: CustomerRequestAnswerInput,
    now = new Date(),
  ): Promise<CustomerRequestInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const found = await tx.customerRequest.findFirst({
        where: { tenantId, id, ...this.reach(principal) },
        select: { id: true, status: true },
      });
      if (!found) throw notFound('request');
      const changed = await tx.customerRequest.updateMany({
        where: { tenantId, id, status: 'OPEN' },
        data: {
          status: input.outcome,
          response: input.response,
          handledById: principal.userId,
          handledAt: now,
        },
      });
      if (changed.count === 0) {
        throw conflict(
          found.status === 'WITHDRAWN'
            ? 'The customer has withdrawn this request.'
            : 'This request has already been answered.',
        );
      }
      await this.audit.record(tx, {
        action: 'customer_request.answered',
        entityType: 'customer_request',
        entityId: id,
        metadata: { outcome: input.outcome },
      });
      const row = await tx.customerRequest.findFirstOrThrow({ where: { tenantId, id }, include });
      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { slug: true },
      });
      await this.notifier.raise(tx, {
        tenantId,
        event: 'request.answered',
        to: { customerId: row.customer.id },
        entityType: 'customer_request',
        entityId: id,
        link: `/${tenant?.slug ?? ''}/account/requests`,
        variables: {
          reference: row.booking ? `booking ${row.booking.reference}` : 'your question',
          outcome: input.outcome === 'RESOLVED' ? 'done' : 'declined',
          answer: input.response,
        },
      });
      return toInfo(
        row,
        await tenantTimezone(tx, tenantId),
        await userNames(tx, [principal.userId]),
      );
    });
  }

  /**
   * Someone limited to branches sees requests about bookings at those
   * branches. General questions belong to no branch and are seen by all.
   */
  private reach(principal: Principal): Prisma.CustomerRequestWhereInput {
    if (!principal.branchIds) return {};
    return {
      OR: [{ bookingId: null }, { booking: { branchId: { in: [...principal.branchIds] } } }],
    };
  }
}

function toInfo(row: Row, timezone: string, names: Map<string, string>): CustomerRequestInfo {
  return {
    ...toPortalRequest({
      ...row,
      booking: row.booking ? { id: row.booking.id, reference: row.booking.reference } : null,
    }),
    customer: {
      id: row.customer.id,
      displayName: customerName(row.customer),
      email: row.customer.email,
      phone: row.customer.phone,
    },
    bookingStatus: row.booking?.status ?? null,
    timezone: row.booking?.branch.timezone ?? timezone,
    handledBy: row.handledById
      ? { id: row.handledById, name: names.get(row.handledById) ?? 'Someone' }
      : null,
  };
}
