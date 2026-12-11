import type { Prisma, PrismaClient } from '../generated/client.js';
import type { BillingEvent } from './cycle.js';
import { notify } from '../notifications/notify.js';
import { money } from './money.js';
import { loadPlatformSettings } from './settings.js';

type Db = PrismaClient | Prisma.TransactionClient;

export interface BillingNotice {
  to: string;
  subject: string;
  text: string;
  html: string;
}

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function render(to: string, subject: string, paragraphs: string[]): BillingNotice {
  const footer = 'You receive this because you are an owner of this business on RentFlow.';
  return {
    to,
    subject,
    text: [...paragraphs, footer].join('\n\n'),
    html: [
      '<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:15px;line-height:1.5;color:#111827;max-width:520px">',
      ...paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`),
      `<p style="font-size:13px;color:#6b7280">${escapeHtml(footer)}</p>`,
      '</div>',
    ].join(''),
  };
}

const day = (date: Date): string => date.toISOString().slice(0, 10);

/**
 * Turns what a billing cycle did into emails for the owners of each business.
 * Events nobody needs to hear about (a skipped downgrade) produce nothing.
 */
export async function billingNotices(db: Db, events: BillingEvent[]): Promise<BillingNotice[]> {
  const notices: BillingNotice[] = [];
  for (const event of events) {
    // Everything but a new invoice goes through the notification engine.
    if (event.type !== 'INVOICE_ISSUED') continue;
    const tenant = await db.tenant.findUnique({
      where: { id: event.tenantId },
      select: {
        name: true,
        memberships: {
          where: {
            status: 'ACTIVE',
            roles: { some: { role: { key: 'TENANT_OWNER', isSystem: true } } },
          },
          select: { user: { select: { email: true, status: true } } },
        },
      },
    });
    if (!tenant) continue;
    const owners = tenant.memberships
      .filter((membership) => membership.user.status === 'ACTIVE')
      .map((membership) => membership.user.email);

    let subject: string;
    let paragraphs: string[];
    if (event.type === 'INVOICE_ISSUED') {
      const invoice = event.invoiceId
        ? await db.invoice.findUnique({ where: { id: event.invoiceId } })
        : null;
      if (!invoice || invoice.status !== 'OPEN') continue;
      subject = `RentFlow invoice ${invoice.number} for ${tenant.name}`;
      paragraphs = [
        `A new subscription invoice was issued for ${tenant.name}.`,
        `Invoice ${invoice.number}: ${invoice.currency} ${money(invoice.total)}, due ${day(invoice.dueAt)}.`,
        'Open Billing in RentFlow to see the invoice.',
      ];
    } else {
      continue;
    }
    for (const to of owners) notices.push(render(to, subject, paragraphs));
  }
  return notices;
}

/**
 * Tells the people who look after billing what a billing cycle did to their
 * subscription: a payment that is overdue, a subscription that has ended.
 * Written once per business, event and day.
 */
export async function raiseBillingNotifications(
  db: Db,
  events: BillingEvent[],
  now = new Date(),
): Promise<number> {
  let written = 0;
  if (events.length === 0) return written;
  const { trialArchiveDays } = await loadPlatformSettings(db);
  for (const event of events) {
    // An archived business has nobody signed in to read a notice.
    if (
      event.type === 'INVOICE_ISSUED' ||
      event.type === 'DOWNGRADE_SKIPPED' ||
      event.type === 'TRIAL_ARCHIVED' ||
      event.type === 'TRIAL_PURGED'
    ) {
      continue;
    }
    const tenant = await db.tenant.findUnique({
      where: { id: event.tenantId },
      select: { name: true, subscription: { select: { id: true } } },
    });
    if (!tenant) continue;
    const detail =
      event.type === 'PAST_DUE'
        ? `A subscription payment for ${tenant.name} is overdue. Pay the open invoice to keep the subscription active.`
        : event.type === 'TRIAL_ENDED'
          ? `The free trial for ${tenant.name} has ended. Changes are disabled until the first invoice is paid. If it is still unpaid after ${trialArchiveDays} ${trialArchiveDays === 1 ? 'day' : 'days'}, the account is archived.`
          : event.type === 'EXPIRED'
            ? `The subscription for ${tenant.name} expired because an invoice stayed unpaid. Your data is kept, but changes are disabled until the overdue invoice is paid.`
            : `The subscription for ${tenant.name} was cancelled at the end of its period, as requested. Your data is kept. Choose a plan in Billing to start again.`;
    written += await notify(db, {
      tenantId: event.tenantId,
      event: event.type === 'PAST_DUE' ? 'subscription.payment_failed' : 'subscription.expiring',
      to: { branchId: null },
      entityType: 'subscription',
      entityId: tenant.subscription?.id ?? null,
      occurrence: `${event.type}-${day(now)}`,
      link: '/app/billing',
      variables: { detail },
      now,
    });
  }
  return written;
}
