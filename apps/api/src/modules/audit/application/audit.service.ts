import { Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import type { AuditLogEntry, PaginationMeta } from '@rentflow/types';
import { totalPages, type AuditQuery } from '@rentflow/validation';
import { PlatformPrismaService } from '../../../common/database/platform-prisma.service.js';
import { TenantDb } from '../../../common/database/tenant-db.service.js';
import { currentRequestContext } from '../../../common/http/request-context.js';

export interface AuditRecord {
  action: string;
  entityType: string;
  entityId?: string;
  /** Never put secrets, tokens, or passwords here. */
  metadata?: Prisma.InputJsonObject;
  /** Defaults to the tenant and user of the current request. */
  tenantId?: string | null;
  actorUserId?: string | null;
}

export interface SecurityEventRecord {
  type: string;
  userId?: string | null;
  tenantId?: string | null;
  metadata?: Prisma.InputJsonObject;
}

type Writer = Pick<Prisma.TransactionClient, 'auditLog'>;

/**
 * Append-only audit trail. The database refuses UPDATE and DELETE on these
 * tables for every application role, so an entry cannot be altered afterwards.
 */
@Injectable()
export class AuditService {
  constructor(
    private readonly platform: PlatformPrismaService,
    private readonly tenantDb: TenantDb,
  ) {}

  /**
   * Writes an audit entry using `db` — pass the transaction of the change being
   * recorded, so the change and its audit entry commit or roll back together.
   */
  async record(db: Writer, record: AuditRecord): Promise<void> {
    const context = currentRequestContext();
    await db.auditLog.create({
      data: {
        tenantId:
          record.tenantId === undefined ? (context?.principal?.tenantId ?? null) : record.tenantId,
        actorUserId:
          record.actorUserId === undefined
            ? (context?.principal?.userId ?? null)
            : record.actorUserId,
        action: record.action,
        entityType: record.entityType,
        entityId: record.entityId ?? null,
        metadata: record.metadata ?? {},
        ip: context?.ip ?? null,
        requestId: context?.requestId ?? null,
      },
    });
  }

  /** Records a security-relevant event (identity scope, not tenant scope). */
  async securityEvent(event: SecurityEventRecord): Promise<void> {
    const context = currentRequestContext();
    await this.platform.client.securityEvent.create({
      data: {
        type: event.type,
        userId: event.userId ?? null,
        tenantId: event.tenantId ?? null,
        metadata: event.metadata ?? {},
        ip: context?.ip ?? null,
        userAgent: context?.userAgent ?? null,
      },
    });
  }

  /** Audit entries of the current tenant, newest first. */
  list(query: AuditQuery): Promise<{ items: AuditLogEntry[]; pagination: PaginationMeta }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const where: Prisma.AuditLogWhereInput = {
        tenantId,
        ...(query.action ? { action: { contains: query.action, mode: 'insensitive' } } : {}),
        ...(query.entityType ? { entityType: query.entityType } : {}),
      };
      const [total, rows] = await Promise.all([
        tx.auditLog.count({ where }),
        tx.auditLog.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);

      const actorIds = [
        ...new Set(rows.flatMap((row) => (row.actorUserId ? [row.actorUserId] : []))),
      ];
      const actors = actorIds.length
        ? await tx.user.findMany({
            where: { id: { in: actorIds } },
            select: { id: true, email: true, firstName: true, lastName: true },
          })
        : [];
      const actorById = new Map(actors.map((actor) => [actor.id, actor]));

      const items = rows.map((row): AuditLogEntry => {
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
        };
      });

      return {
        items,
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: totalPages(total, query.pageSize),
        },
      };
    });
  }
}
