import { Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import type { CustomerInfo, PaginationMeta } from '@rentflow/types';
import { totalPages, type CustomerInput, type CustomerQuery } from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { inUse, invalid, notFound } from '../../catalog/application/catalog.support.js';

interface CustomerRow {
  id: string;
  type: CustomerInfo['type'];
  firstName: string;
  lastName: string;
  companyName: string;
  email: string | null;
  phone: string;
  groupTag: string | null;
  status: CustomerInfo['status'];
  notes: string;
  createdAt: Date;
}

export const customerName = (row: {
  type: string;
  firstName: string;
  lastName: string;
  companyName: string;
}): string =>
  row.type === 'COMPANY' && row.companyName
    ? row.companyName
    : `${row.firstName} ${row.lastName}`.trim();

const toInfo = (row: CustomerRow): CustomerInfo => ({
  id: row.id,
  type: row.type,
  firstName: row.firstName,
  lastName: row.lastName,
  companyName: row.companyName,
  displayName: customerName(row),
  email: row.email,
  phone: row.phone,
  groupTag: row.groupTag,
  status: row.status,
  notes: row.notes,
  createdAt: row.createdAt.toISOString(),
});

/**
 * The people and companies a business rents to. Customers belong to the whole
 * business, not to a branch: someone may rent from any of them.
 */
@Injectable()
export class CustomersService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
  ) {}

  list(query: CustomerQuery): Promise<{ items: CustomerInfo[]; pagination: PaginationMeta }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const q = query.q;
      const contains = (value: string) => ({ contains: value, mode: 'insensitive' as const });
      const where: Prisma.CustomerWhereInput = {
        tenantId,
        // Archived customers are listed only when asked for.
        status: query.status ?? { not: 'ARCHIVED' },
        ...(q
          ? {
              OR: [
                { firstName: contains(q) },
                { lastName: contains(q) },
                { companyName: contains(q) },
                { email: contains(q) },
                { phone: contains(q) },
              ],
            }
          : {}),
      };
      const [total, rows] = await Promise.all([
        tx.customer.count({ where }),
        tx.customer.findMany({
          where,
          orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      return {
        items: rows.map(toInfo),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: totalPages(total, query.pageSize),
        },
      };
    });
  }

  get(id: string): Promise<CustomerInfo> {
    return this.tenantDb.run(async (tx, tenantId) => toInfo(await this.require(tx, tenantId, id)));
  }

  create(input: CustomerInput): Promise<CustomerInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      await this.assertEmailFree(tx, tenantId, input.email, null);
      const row = await tx.customer.create({ data: { tenantId, ...input } });
      await this.audit.record(tx, {
        action: 'customer.created',
        entityType: 'customer',
        entityId: row.id,
        metadata: { name: customerName(row) },
      });
      return toInfo(row);
    });
  }

  update(id: string, input: CustomerInput): Promise<CustomerInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.require(tx, tenantId, id);
      await this.assertEmailFree(tx, tenantId, input.email, id);
      await tx.customer.updateMany({ where: { tenantId, id }, data: input });
      await this.audit.record(tx, {
        action: 'customer.updated',
        entityType: 'customer',
        entityId: id,
        metadata:
          current.status === input.status
            ? { name: customerName(input) }
            : { name: customerName(input), from: current.status, to: input.status },
      });
      return toInfo(await this.require(tx, tenantId, id));
    });
  }

  /** Only a customer with no bookings can be deleted; others are archived. */
  remove(id: string): Promise<void> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const current = await this.require(tx, tenantId, id);
      const bookings = await tx.booking.count({ where: { tenantId, customerId: id } });
      if (bookings > 0) {
        throw inUse('This customer has bookings. Archive them instead of deleting.');
      }
      await tx.customer.deleteMany({ where: { tenantId, id } });
      await this.audit.record(tx, {
        action: 'customer.deleted',
        entityType: 'customer',
        entityId: id,
        metadata: { name: customerName(current) },
      });
    });
  }

  private async require(tx: TenantTx, tenantId: string, id: string): Promise<CustomerRow> {
    const row = await tx.customer.findFirst({ where: { tenantId, id } });
    if (!row) throw notFound('customer');
    return row;
  }

  private async assertEmailFree(
    tx: TenantTx,
    tenantId: string,
    email: string | null,
    exceptId: string | null,
  ): Promise<void> {
    if (!email) return;
    const taken = await tx.customer.count({
      where: { tenantId, email, ...(exceptId ? { id: { not: exceptId } } : {}) },
    });
    if (taken > 0) throw invalid('email', 'Another customer already has this email address');
  }
}
