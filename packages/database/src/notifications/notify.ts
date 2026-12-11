import {
  defaultTemplate,
  notificationEvent,
  renderTemplate,
  type NotificationChannel,
  type NotificationEventKey,
} from '@rentflow/types';
import type { Prisma, PrismaClient } from '../generated/client.js';
import { entitledFeatures } from '../saas/entitlements.js';

type Db = PrismaClient | Prisma.TransactionClient;

export type NotifyRecipients =
  /** The customer the event is about. */
  | { customerId: string }
  /** Named staff, such as the person a job was assigned to. */
  | { userIds: readonly string[] }
  /**
   * Everyone who holds the event's permission. With a branch, only those who
   * reach that branch.
   */
  | { branchId: string | null };

export interface NotifyInput {
  tenantId: string;
  event: NotificationEventKey;
  to: NotifyRecipients;
  /** What the message is about, for the delivery log and for finding it again. */
  entityType: string;
  entityId: string | null;
  /** Values for the {{names}} in the wording. `business` and `customerName` are filled in. */
  variables: Readonly<Record<string, string>>;
  /** A path inside the web application. */
  link?: string;
  /**
   * Tells two messages about the same thing apart, such as two due dates of
   * one rental. Without it, one message per event, entity, channel and person.
   */
  occurrence?: string;
  now?: Date;
}

const personName = (row: {
  firstName: string;
  lastName: string;
  companyName?: string | null;
}): string =>
  [row.firstName, row.lastName].filter(Boolean).join(' ').trim() || row.companyName || '';

/** Text messages are kept short whatever the wording says. */
const SMS_LIMIT = 480;

/**
 * Writes the messages one event produces: one row per person and channel.
 * Nothing is delivered here. In-app messages are complete as written; emails
 * and text messages wait for the worker.
 *
 * Call it in the transaction that made the change, so a message exists exactly
 * when the change does. Raising the same event twice writes nothing new.
 *
 * Returns how many messages were written.
 */
export async function notify(db: Db, input: NotifyInput): Promise<number> {
  const definition = notificationEvent(input.event);
  if (!definition) throw new Error(`Unknown notification event "${input.event}"`);
  const now = input.now ?? new Date();
  const { tenantId } = input;

  const [tenant, switches, templates] = await Promise.all([
    db.tenant.findUnique({
      where: { id: tenantId },
      select: {
        name: true,
        status: true,
        subscription: { select: { plan: { select: { features: true } } } },
      },
    }),
    db.notificationPreference.findMany({
      where: { tenantId, event: input.event },
      select: { userId: true, channel: true, enabled: true },
    }),
    db.notificationTemplate.findMany({
      where: { tenantId, event: input.event },
      select: { channel: true, subject: true, body: true },
    }),
  ]);
  if (!tenant) return 0;

  const businessSwitch = new Map(
    switches.filter((row) => row.userId === null).map((row) => [row.channel, row.enabled]),
  );
  const channels = definition.channels.filter(
    (channel) => businessSwitch.get(channel) ?? definition.defaultChannels.includes(channel),
  );
  if (channels.length === 0) return 0;

  // A business's own wording is a plan feature: without it the standard
  // wording is sent, and what the business wrote is kept for when it returns.
  const ownWording =
    tenant.subscription !== null &&
    entitledFeatures(tenant.subscription.plan).includes('notification_templates');
  const wording = (channel: NotificationChannel) =>
    (ownWording ? templates.find((row) => row.channel === channel) : undefined) ??
    defaultTemplate(definition, channel);

  interface Target {
    userId: string | null;
    customerId: string | null;
    name: string;
    email: string | null;
    phone: string;
    allows: (channel: NotificationChannel) => boolean;
  }
  const targets: Target[] = [];

  if (definition.audience === 'CUSTOMER') {
    if (!('customerId' in input.to)) {
      throw new Error(`"${input.event}" goes to a customer`);
    }
    const customer = await db.customer.findFirst({
      where: { tenantId, id: input.to.customerId },
      select: {
        id: true,
        userId: true,
        firstName: true,
        lastName: true,
        companyName: true,
        email: true,
        phone: true,
        notifyEmail: true,
        notifySms: true,
      },
    });
    if (!customer) return 0;
    targets.push({
      userId: customer.userId,
      customerId: customer.id,
      name: personName(customer),
      email: customer.email,
      phone: customer.phone,
      // A reminder is the customer's to refuse; anything else belongs to the booking.
      allows: (channel) =>
        !definition.optional ||
        (channel === 'EMAIL'
          ? customer.notifyEmail
          : channel === 'SMS'
            ? customer.notifySms
            : true),
    });
  } else {
    if ('customerId' in input.to) throw new Error(`"${input.event}" goes to staff`);
    const to = input.to;
    const named = 'userIds' in to ? [...new Set(to.userIds)] : null;
    if (named?.length === 0) return 0;
    if (!named && !definition.permission) {
      throw new Error(`"${input.event}" needs its recipients named`);
    }
    const members = await db.tenantMembership.findMany({
      where: {
        tenantId,
        status: 'ACTIVE',
        user: { status: 'ACTIVE' },
        ...(named
          ? { userId: { in: named } }
          : {
              roles: {
                some: {
                  role: {
                    permissions: { some: { permission: { key: definition.permission ?? '' } } },
                  },
                },
              },
              ...('branchId' in to && to.branchId
                ? {
                    OR: [
                      { branches: { none: {} } },
                      { branches: { some: { branchId: to.branchId } } },
                    ],
                  }
                : {}),
            }),
      },
      select: {
        userId: true,
        user: { select: { email: true, firstName: true, lastName: true } },
      },
      take: 500,
    });
    for (const member of members) {
      const own = new Map(
        switches
          .filter((row) => row.userId === member.userId)
          .map((row) => [row.channel, row.enabled]),
      );
      targets.push({
        userId: member.userId,
        customerId: null,
        name: personName(member.user),
        email: member.user.email,
        phone: '',
        allows: (channel) => own.get(channel) ?? true,
      });
    }
  }

  const rows: Prisma.NotificationCreateManyInput[] = [];
  for (const target of targets) {
    const values = {
      customerName: target.customerId ? target.name : '',
      ...input.variables,
      business: tenant.name,
    };
    for (const channel of channels) {
      if (!target.allows(channel)) continue;
      const recipient =
        channel === 'EMAIL' ? (target.email ?? '') : channel === 'SMS' ? target.phone.trim() : '';
      if (channel === 'IN_APP' ? !target.userId : recipient === '') continue;
      const template = wording(channel);
      const subject = renderTemplate(template.subject, values).trim().slice(0, 200);
      const body = renderTemplate(template.body, values).trim();
      rows.push({
        tenantId,
        event: input.event,
        channel,
        audience: definition.audience,
        userId: target.userId,
        customerId: target.customerId,
        recipient,
        subject: subject || definition.label,
        body: channel === 'SMS' ? body.slice(0, SMS_LIMIT) : body,
        link: input.link ?? '',
        entityType: input.entityType,
        entityId: input.entityId,
        dedupeKey: [
          tenantId,
          input.event,
          input.entityId ?? '-',
          input.occurrence ?? '',
          channel,
          target.userId ?? target.customerId,
        ].join(':'),
        // Nothing has to leave the building for an in-app message.
        status: channel === 'IN_APP' ? 'SENT' : 'PENDING',
        sentAt: channel === 'IN_APP' ? now : null,
        nextAttemptAt: now,
        createdAt: now,
      });
    }
  }
  if (rows.length === 0) return 0;
  const written = await db.notification.createMany({ data: rows, skipDuplicates: true });
  return written.count;
}
