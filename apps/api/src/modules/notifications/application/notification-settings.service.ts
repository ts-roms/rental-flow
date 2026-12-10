import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import {
  NOTIFICATION_EVENTS,
  defaultTemplate,
  notificationEvent,
  renderTemplate,
  type NotificationDelivery,
  type NotificationDeliveryDetail,
  type NotificationPreview,
  type NotificationSettings,
  type PaginationMeta,
} from '@rentflow/types';
import {
  totalPages,
  type NotificationDeliveryQuery,
  type NotificationSwitchesInput,
  type NotificationTarget,
  type NotificationTemplateInput,
  type ReminderSettingsInput,
} from '@rentflow/validation';
import { ENV, type ApiEnv } from '../../../common/config/config.module.js';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { conflict, notFound } from '../../catalog/application/catalog.support.js';
import { customerName } from '../../customers/application/customers.service.js';
import { userNames } from '../../inventory/application/inventory.support.js';

/** What a preview fills the names with. */
const SAMPLE: Record<string, string> = {
  business: 'Your business',
  customerName: 'Maria Santos',
  reference: 'BK-7F3K9Q',
  items: '2 × Folding chair, Sound system',
  startsAt: '12 Jan 2027, 9:00 AM',
  endsAt: '14 Jan 2027, 9:00 AM',
  dueAt: '14 Jan 2027, 9:00 AM',
  returnedAt: '14 Jan 2027, 8:40 AM',
  total: 'PHP 4,500.00',
  amount: 'PHP 1,500.00',
  method: 'cash',
  branch: 'Main branch',
  reason: 'Requested by the customer',
  outcome: 'done',
  answer: 'We moved your booking as you asked.',
  requestType: 'reschedule',
  channel: 'booked online',
  number: 'WO-000012',
  title: 'Replace brake pads',
  unit: 'CAR-001',
  plannedStart: '15 Jan 2027, 9:00 AM',
  priority: 'high',
  document: "driver's licence",
  expiresOn: '31 Jan 2027',
  detail: 'A subscription payment is overdue.',
};

const deliveryInclude = {
  customer: { select: { firstName: true, lastName: true, companyName: true, type: true } },
} as const;
type DeliveryRow = Prisma.NotificationGetPayload<{ include: typeof deliveryInclude }>;

const toDelivery = (row: DeliveryRow, names: Map<string, string>): NotificationDelivery => ({
  id: row.id,
  event: row.event,
  eventLabel: notificationEvent(row.event)?.label ?? row.event,
  channel: row.channel,
  audience: row.audience,
  recipientName:
    row.audience === 'CUSTOMER' && row.customer
      ? customerName(row.customer)
      : ((row.userId ? names.get(row.userId) : undefined) ?? ''),
  recipient: row.recipient,
  subject: row.subject,
  status: row.status,
  attempts: row.attempts,
  lastError: row.lastError,
  sentAt: row.sentAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
});

/**
 * What a business controls about its notifications: which go out on which
 * channel, how they are worded, when reminders are sent, and the record of
 * what was sent.
 */
@Injectable()
export class NotificationSettingsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: ApiEnv,
  ) {}

  settings(): Promise<NotificationSettings> {
    return this.tenantDb.run((tx, tenantId) => this.read(tx, tenantId));
  }

  /** Switches a notification on or off for the whole business, per channel. */
  setSwitches(input: NotificationSwitchesInput): Promise<NotificationSettings> {
    return this.tenantDb.run(async (tx, tenantId) => {
      for (const item of input.switches) {
        await tx.notificationPreference.deleteMany({
          where: { tenantId, userId: null, event: item.event, channel: item.channel },
        });
        await tx.notificationPreference.create({
          data: { tenantId, event: item.event, channel: item.channel, enabled: item.enabled },
        });
      }
      await this.audit.record(tx, {
        action: 'notifications.switches_changed',
        entityType: 'notification_settings',
        metadata: { switches: input.switches },
      });
      return this.read(tx, tenantId);
    });
  }

  /** Saves the business's own wording for one notification on one channel. */
  saveTemplate(userId: string, input: NotificationTemplateInput): Promise<NotificationSettings> {
    return this.tenantDb.run(async (tx, tenantId) => {
      await tx.notificationTemplate.upsert({
        where: {
          tenantId_event_channel: { tenantId, event: input.event, channel: input.channel },
        },
        create: { tenantId, ...input, updatedById: userId },
        update: { subject: input.subject, body: input.body, updatedById: userId },
      });
      await this.audit.record(tx, {
        action: 'notifications.template_saved',
        entityType: 'notification_template',
        metadata: { event: input.event, channel: input.channel },
      });
      return this.read(tx, tenantId);
    });
  }

  /** Goes back to the wording built into the application. */
  resetTemplate(target: NotificationTarget): Promise<NotificationSettings> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const removed = await tx.notificationTemplate.deleteMany({
        where: { tenantId, event: target.event, channel: target.channel },
      });
      if (removed.count > 0) {
        await this.audit.record(tx, {
          action: 'notifications.template_reset',
          entityType: 'notification_template',
          metadata: { event: target.event, channel: target.channel },
        });
      }
      return this.read(tx, tenantId);
    });
  }

  /** Shows wording with example values filled in. Nothing is saved or sent. */
  preview(input: NotificationTemplateInput): Promise<NotificationPreview> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { name: true },
      });
      const values = { ...SAMPLE, business: tenant?.name ?? SAMPLE.business ?? '' };
      return {
        subject: renderTemplate(input.subject, values),
        body: renderTemplate(input.body, values),
      };
    });
  }

  setReminder(input: ReminderSettingsInput): Promise<NotificationSettings> {
    return this.tenantDb.run(async (tx, tenantId) => {
      await tx.businessSettings.upsert({
        where: { tenantId },
        create: { tenantId, reminderHoursBefore: input.reminderHoursBefore },
        update: { reminderHoursBefore: input.reminderHoursBefore },
      });
      await this.audit.record(tx, {
        action: 'notifications.reminder_changed',
        entityType: 'notification_settings',
        metadata: { reminderHoursBefore: input.reminderHoursBefore },
      });
      return this.read(tx, tenantId);
    });
  }

  // --- The record of what was sent ---------------------------------------------------

  deliveries(
    query: NotificationDeliveryQuery,
  ): Promise<{ items: NotificationDelivery[]; pagination: PaginationMeta }> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const where: Prisma.NotificationWhereInput = {
        tenantId,
        ...(query.status ? { status: query.status } : {}),
        ...(query.channel ? { channel: query.channel } : {}),
        ...(query.event ? { event: query.event } : {}),
        ...(query.audience ? { audience: query.audience } : {}),
        ...(query.q
          ? {
              OR: [
                { recipient: { contains: query.q, mode: 'insensitive' } },
                { subject: { contains: query.q, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const [rows, total] = await Promise.all([
        tx.notification.findMany({
          where,
          include: deliveryInclude,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        tx.notification.count({ where }),
      ]);
      const names = await userNames(
        tx,
        rows.map((row) => row.userId),
      );
      return {
        items: rows.map((row) => toDelivery(row, names)),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: totalPages(total, query.pageSize),
        },
      };
    });
  }

  delivery(id: string): Promise<NotificationDeliveryDetail> {
    return this.tenantDb.run((tx, tenantId) => this.detail(tx, tenantId, id));
  }

  /** Puts a message that failed, or was skipped, back in line to be sent. */
  retry(id: string, now = new Date()): Promise<NotificationDeliveryDetail> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const changed = await tx.notification.updateMany({
        where: { tenantId, id, status: { in: ['FAILED', 'SKIPPED'] }, channel: { not: 'IN_APP' } },
        data: { status: 'PENDING', attempts: 0, nextAttemptAt: now, lastError: '' },
      });
      if (changed.count === 0) {
        const exists = await tx.notification.count({ where: { tenantId, id } });
        if (exists === 0) throw notFound('notification');
        throw conflict('Only a message that failed or was skipped can be sent again.');
      }
      await this.audit.record(tx, {
        action: 'notifications.retried',
        entityType: 'notification',
        entityId: id,
        metadata: {},
      });
      return this.detail(tx, tenantId, id);
    });
  }

  // --- Internals ---------------------------------------------------------------------

  private async detail(
    tx: TenantTx,
    tenantId: string,
    id: string,
  ): Promise<NotificationDeliveryDetail> {
    const row = await tx.notification.findFirst({
      where: { tenantId, id },
      include: {
        ...deliveryInclude,
        logs: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 50 },
      },
    });
    if (!row) throw notFound('notification');
    const names = await userNames(tx, [row.userId]);
    return {
      ...toDelivery(row, names),
      body: row.body,
      attemptLog: row.logs.map((log) => ({
        attempt: log.attempt,
        ok: log.ok,
        detail: log.detail,
        createdAt: log.createdAt.toISOString(),
      })),
    };
  }

  private async read(tx: TenantTx, tenantId: string): Promise<NotificationSettings> {
    const [switches, templates, settings] = await Promise.all([
      tx.notificationPreference.findMany({
        where: { tenantId, userId: null },
        select: { event: true, channel: true, enabled: true },
      }),
      tx.notificationTemplate.findMany({
        where: { tenantId },
        select: { event: true, channel: true, subject: true, body: true },
      }),
      tx.businessSettings.findUnique({
        where: { tenantId },
        select: { reminderHoursBefore: true },
      }),
    ]);
    return {
      events: NOTIFICATION_EVENTS.map((event) => ({
        key: event.key,
        label: event.label,
        description: event.description,
        audience: event.audience,
        optional: event.optional,
        variables: [...event.variables],
        channels: event.channels.map((channel) => {
          const own = templates.find((row) => row.event === event.key && row.channel === channel);
          const builtIn = defaultTemplate(event, channel);
          return {
            channel,
            enabled:
              switches.find((row) => row.event === event.key && row.channel === channel)?.enabled ??
              event.defaultChannels.includes(channel),
            customised: Boolean(own),
            subject: own?.subject ?? builtIn.subject,
            body: own?.body ?? builtIn.body,
            defaultSubject: builtIn.subject,
            defaultBody: builtIn.body,
          };
        }),
      })),
      reminderHoursBefore: settings?.reminderHoursBefore ?? 24,
      smsAvailable: this.env.SMS_PROVIDER !== 'none',
    };
  }
}
