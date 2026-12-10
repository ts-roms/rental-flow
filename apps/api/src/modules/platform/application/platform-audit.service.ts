import { Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import type { AuditLogEntry, PaginationMeta } from '@rentflow/types';
import { totalPages, type PlatformAuditQuery } from '@rentflow/validation';
import { PlatformPrismaService } from '../../../common/database/platform-prisma.service.js';

export type PlatformAuditEntry = AuditLogEntry & { tenant: { id: string; name: string } | null };

/** The audit trail across every tenant and the platform itself. */
@Injectable()
export class PlatformAuditService {
  constructor(private readonly platform: PlatformPrismaService) {}

  async list(
    query: PlatformAuditQuery,
  ): Promise<{ items: PlatformAuditEntry[]; pagination: PaginationMeta }> {
    const db = this.platform.client;
    const where: Prisma.AuditLogWhereInput = {
      ...(query.tenantId ? { tenantId: query.tenantId } : {}),
      ...(query.action ? { action: { contains: query.action, mode: 'insensitive' } } : {}),
    };
    const [total, rows] = await Promise.all([
      db.auditLog.count({ where }),
      db.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    const ids = <T extends string | null>(values: T[]) => [
      ...new Set(values.filter((value): value is NonNullable<T> => value !== null)),
    ];
    const [actors, tenants] = await Promise.all([
      db.user.findMany({
        where: { id: { in: ids(rows.map((row) => row.actorUserId)) } },
        select: { id: true, email: true, firstName: true, lastName: true },
      }),
      db.tenant.findMany({
        where: { id: { in: ids(rows.map((row) => row.tenantId)) } },
        select: { id: true, name: true },
      }),
    ]);
    const actorById = new Map(actors.map((actor) => [actor.id, actor]));
    const tenantById = new Map(tenants.map((tenant) => [tenant.id, tenant]));

    return {
      items: rows.map((row) => {
        const actor = row.actorUserId ? actorById.get(row.actorUserId) : undefined;
        return {
          id: row.id,
          action: row.action,
          entityType: row.entityType,
          entityId: row.entityId,
          actor: actor
            ? {
                id: actor.id,
                name: `${actor.firstName} ${actor.lastName}`.trim(),
                email: actor.email,
              }
            : null,
          metadata: (row.metadata ?? {}) as Record<string, unknown>,
          ip: row.ip,
          createdAt: row.createdAt.toISOString(),
          tenant: (row.tenantId && tenantById.get(row.tenantId)) || null,
        };
      }),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: totalPages(total, query.pageSize),
      },
    };
  }
}
