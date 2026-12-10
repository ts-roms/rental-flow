import { Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import {
  NOTIFICATION_EVENTS,
  type InboxNotification,
  type InboxSummary,
  type MyNotificationPreference,
  type PaginationMeta,
} from '@rentflow/types';
import { totalPages, type InboxQuery, type NotificationSwitchesInput } from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import type { Principal } from '../../../common/http/request-context.js';
import { invalid, notFound } from '../../catalog/application/catalog.support.js';

type Row = Prisma.NotificationGetPayload<object>;

const toInbox = (row: Row): InboxNotification => ({
  id: row.id,
  event: row.event,
  subject: row.subject,
  body: row.body,
  link: row.link,
  readAt: row.readAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
});

/** Whose list is being read: a staff member's, or a customer's own. */
export type InboxOwner =
  | { audience: 'STAFF'; userId: string }
  | { audience: 'CUSTOMER'; userId: string; customerId: string };

const ownerWhere = (tenantId: string, owner: InboxOwner): Prisma.NotificationWhereInput => ({
  tenantId,
  channel: 'IN_APP',
  audience: owner.audience,
  userId: owner.userId,
  ...(owner.audience === 'CUSTOMER' ? { customerId: owner.customerId } : {}),
});

/**
 * The in-app messages of one person. Everything here is filtered by the
 * signed-in user's own id: nobody reads another person's list.
 */
@Injectable()
export class InboxService {
  constructor(private readonly tenantDb: TenantDb) {}

  // --- Reading, in a transaction the caller opened ----------------------------------

  /** For a customer on a business's site, whose business comes from the address, not the session. */
  listFor(tenantId: string, owner: InboxOwner, query: InboxQuery) {
    return this.tenantDb.runAs(tenantId, (tx, id) => this.listIn(tx, id, owner, query));
  }
  summaryFor(tenantId: string, owner: InboxOwner): Promise<InboxSummary> {
    return this.tenantDb.runAs(tenantId, (tx, id) => this.summaryIn(tx, id, owner));
  }
  markReadFor(tenantId: string, owner: InboxOwner, id: string | null): Promise<InboxSummary> {
    return this.tenantDb.runAs(tenantId, (tx, tenant) => this.markReadIn(tx, tenant, owner, id));
  }

  async listIn(
    tx: TenantTx,
    tenantId: string,
    owner: InboxOwner,
    query: InboxQuery,
  ): Promise<{ items: InboxNotification[]; pagination: PaginationMeta }> {
    const where: Prisma.NotificationWhereInput = {
      ...ownerWhere(tenantId, owner),
      ...(query.unread ? { readAt: null } : {}),
    };
    const [rows, total] = await Promise.all([
      tx.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      tx.notification.count({ where }),
    ]);
    return {
      items: rows.map(toInbox),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: totalPages(total, query.pageSize),
      },
    };
  }

  async summaryIn(tx: TenantTx, tenantId: string, owner: InboxOwner): Promise<InboxSummary> {
    const unread = await tx.notification.count({
      where: { ...ownerWhere(tenantId, owner), readAt: null },
    });
    return { unread };
  }

  async markReadIn(
    tx: TenantTx,
    tenantId: string,
    owner: InboxOwner,
    id: string | null,
    now = new Date(),
  ): Promise<InboxSummary> {
    if (id) {
      const found = await tx.notification.count({
        where: { ...ownerWhere(tenantId, owner), id },
      });
      if (found === 0) throw notFound('notification');
    }
    await tx.notification.updateMany({
      where: { ...ownerWhere(tenantId, owner), readAt: null, ...(id ? { id } : {}) },
      data: { readAt: now },
    });
    return this.summaryIn(tx, tenantId, owner);
  }

  // --- Staff ---------------------------------------------------------------------

  list(principal: Principal, query: InboxQuery) {
    return this.tenantDb.run((tx, tenantId) =>
      this.listIn(tx, tenantId, { audience: 'STAFF', userId: principal.userId }, query),
    );
  }

  summary(principal: Principal): Promise<InboxSummary> {
    return this.tenantDb.run((tx, tenantId) =>
      this.summaryIn(tx, tenantId, { audience: 'STAFF', userId: principal.userId }),
    );
  }

  markRead(principal: Principal, id: string | null): Promise<InboxSummary> {
    return this.tenantDb.run((tx, tenantId) =>
      this.markReadIn(tx, tenantId, { audience: 'STAFF', userId: principal.userId }, id),
    );
  }

  /** The events this person could receive, with the business's switch and their own. */
  myPreferences(principal: Principal): Promise<MyNotificationPreference[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const rows = await tx.notificationPreference.findMany({
        where: { tenantId, OR: [{ userId: null }, { userId: principal.userId }] },
        select: { userId: true, event: true, channel: true, enabled: true },
      });
      const find = (userId: string | null, event: string, channel: string) =>
        rows.find((row) => row.userId === userId && row.event === event && row.channel === channel)
          ?.enabled;
      return receivable(principal).map((event) => ({
        key: event.key,
        label: event.label,
        description: event.description,
        channels: event.channels.map((channel) => ({
          channel,
          enabled: find(principal.userId, event.key, channel) ?? true,
          businessEnabled:
            find(null, event.key, channel) ?? event.defaultChannels.includes(channel),
        })),
      }));
    });
  }

  async setMyPreferences(
    principal: Principal,
    input: NotificationSwitchesInput,
  ): Promise<MyNotificationPreference[]> {
    const allowed = new Set(receivable(principal).map((event) => event.key));
    input.switches.forEach((item, index) => {
      if (!allowed.has(item.event)) {
        throw invalid(`switches.${index}.event`, 'You do not receive this notification');
      }
    });
    await this.tenantDb.run(async (tx, tenantId) => {
      for (const item of input.switches) {
        await tx.notificationPreference.deleteMany({
          where: { tenantId, userId: principal.userId, event: item.event, channel: item.channel },
        });
        // On is the starting point, so only a refusal needs a row.
        if (!item.enabled) {
          await tx.notificationPreference.create({
            data: {
              tenantId,
              userId: principal.userId,
              event: item.event,
              channel: item.channel,
              enabled: false,
            },
          });
        }
      }
    });
    return this.myPreferences(principal);
  }
}

/** Staff events this person is in line for: by permission, or by being named. */
const receivable = (principal: Principal) =>
  NOTIFICATION_EVENTS.filter(
    (event) =>
      event.audience === 'STAFF' &&
      (event.permission === null || principal.permissions.has(event.permission)),
  );
