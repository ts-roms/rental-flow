import { NOTIFICATION_MAX_ATTEMPTS, type SendMailJob, type SmsMessage } from '@rentflow/types';
import type { PrismaClient } from '../generated/client.js';

export interface NotificationSenders {
  /** Delivers an email and returns what the server answered, such as a message id. */
  email(message: SendMailJob): Promise<string>;
  /** Delivers a text message. Null when no provider is set up. */
  sms: ((message: SmsMessage) => Promise<string>) | null;
}

export interface DispatchOptions {
  now?: Date;
  /** Most messages to handle in one run. */
  limit?: number;
  /** The web application's address, for turning a message's path into a link. */
  appUrl?: string;
  /** Only this business's messages. Everyone's when left out. */
  tenantId?: string;
}

export interface DispatchResult {
  sent: number;
  /** Failed for now; will be tried again. */
  retrying: number;
  /** Given up. */
  failed: number;
  skipped: number;
}

/** How long to wait after the first, second, third and fourth failed attempt. */
const RETRY_AFTER_SECONDS = [60, 5 * 60, 15 * 60, 60 * 60] as const;
/** A message being sent is left alone this long before another run may take it. */
const LEASE_SECONDS = 5 * 60;

export function retryDelaySeconds(attempt: number): number {
  const index = Math.min(Math.max(attempt, 1), RETRY_AFTER_SECONDS.length) - 1;
  return RETRY_AFTER_SECONDS[index] as number;
}

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** Turns a plain-text message into the email that is sent. */
export function renderNotificationEmail(message: {
  to: string;
  subject: string;
  body: string;
  business: string;
  url: string | null;
}): SendMailJob {
  const paragraphs = message.body
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  const footer = `Sent by ${message.business} through RentFlow.`;
  return {
    to: message.to,
    subject: message.subject,
    text: [...paragraphs, ...(message.url ? [`Open: ${message.url}`] : []), footer].join('\n\n'),
    html: [
      '<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:15px;line-height:1.5;color:#111827;max-width:520px">',
      ...paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`),
      ...(message.url ? [`<p><a href="${escapeHtml(message.url)}">Open in RentFlow</a></p>`] : []),
      `<p style="font-size:13px;color:#6b7280">${escapeHtml(footer)}</p>`,
      '</div>',
    ].join(''),
  };
}

interface Claimed {
  id: string;
  tenant_id: string | null;
  channel: 'EMAIL' | 'SMS' | 'IN_APP';
  recipient: string;
  subject: string;
  body: string;
  link: string;
  attempts: number;
  business: string | null;
}

const errorText = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).slice(0, 500);

/**
 * Delivers messages that are waiting. Each one is claimed first, so two runs
 * (or two workers) never send the same message; a run that dies mid-way leaves
 * its messages to be picked up again after a few minutes.
 *
 * A failed delivery is tried again later, with longer waits each time, and is
 * given up on after the last attempt. Every attempt is logged.
 */
export async function dispatchNotifications(
  db: PrismaClient,
  senders: NotificationSenders,
  options: DispatchOptions = {},
): Promise<DispatchResult> {
  const now = options.now ?? new Date();
  const limit = options.limit ?? 50;
  const appUrl = options.appUrl?.replace(/\/+$/, '') ?? '';
  const tenantId = options.tenantId ?? null;
  const lease = new Date(now.getTime() + LEASE_SECONDS * 1000);

  const claimed = await db.$queryRaw<Claimed[]>`
    WITH due AS (
      SELECT id FROM notifications
       WHERE status = 'PENDING'::"NotificationStatus" AND next_attempt_at <= ${now}
         AND (${tenantId}::uuid IS NULL OR tenant_id = ${tenantId}::uuid)
       ORDER BY next_attempt_at, id
       LIMIT ${limit}
         FOR UPDATE SKIP LOCKED
    )
    UPDATE notifications n
       SET attempts = n.attempts + 1, next_attempt_at = ${lease}
      FROM due
     WHERE n.id = due.id
    RETURNING n.id, n.tenant_id, n.channel::text AS channel, n.recipient, n.subject, n.body,
              n.link, n.attempts,
              (SELECT name FROM tenants t WHERE t.id = n.tenant_id) AS business`;

  const result: DispatchResult = { sent: 0, retrying: 0, failed: 0, skipped: 0 };
  for (const message of claimed) {
    const log = (ok: boolean, detail: string) =>
      db.notificationLog.create({
        data: {
          tenantId: message.tenant_id,
          notificationId: message.id,
          attempt: message.attempts,
          ok,
          detail: detail.slice(0, 500),
        },
      });

    if (message.channel === 'SMS' && !senders.sms) {
      const reason = 'No text-message provider is set up, so the message was not sent.';
      await db.$transaction([
        db.notification.update({
          where: { id: message.id },
          data: { status: 'SKIPPED', lastError: reason },
        }),
        log(false, reason),
      ]);
      result.skipped += 1;
      continue;
    }

    try {
      const answer =
        message.channel === 'SMS'
          ? await (senders.sms as NonNullable<NotificationSenders['sms']>)({
              to: message.recipient,
              text: message.body,
            })
          : await senders.email(
              renderNotificationEmail({
                to: message.recipient,
                subject: message.subject,
                body: message.body,
                business: message.business ?? 'RentFlow',
                url: appUrl && message.link ? `${appUrl}${message.link}` : null,
              }),
            );
      await db.$transaction([
        db.notification.update({
          where: { id: message.id },
          data: { status: 'SENT', sentAt: new Date(), lastError: '' },
        }),
        log(true, answer),
      ]);
      result.sent += 1;
    } catch (error) {
      const detail = errorText(error);
      const givenUp = message.attempts >= NOTIFICATION_MAX_ATTEMPTS;
      await db.$transaction([
        db.notification.update({
          where: { id: message.id },
          data: givenUp
            ? { status: 'FAILED', lastError: detail }
            : {
                lastError: detail,
                nextAttemptAt: new Date(now.getTime() + retryDelaySeconds(message.attempts) * 1000),
              },
        }),
        log(false, detail),
      ]);
      if (givenUp) result.failed += 1;
      else result.retrying += 1;
    }
  }
  return result;
}
