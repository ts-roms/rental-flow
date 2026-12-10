import { MAIL_JOBS, type SendMailJob } from '@rentflow/types';

export interface MailJob {
  id?: string;
  name: string;
  data: SendMailJob;
}

/** The part of a nodemailer transport this processor uses. */
export interface MailTransport {
  sendMail(message: {
    from: string;
    to: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<{ messageId?: string }>;
}

const hasText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

/**
 * Delivers one queued email. A delivery failure throws, so BullMQ retries it
 * with backoff. A malformed job also throws: it fails visibly instead of being
 * dropped.
 */
export async function processMailJob(
  job: MailJob,
  transport: MailTransport,
  from: string,
): Promise<{ messageId: string | null }> {
  if (job.name !== MAIL_JOBS.send) throw new Error(`Unknown mail job "${job.name}"`);
  const { to, subject, text, html } = job.data ?? {};
  if (!hasText(to) || !hasText(subject) || !hasText(text) || !hasText(html)) {
    throw new Error('Mail job is missing to, subject, text, or html');
  }
  const info = await transport.sendMail({ from, to, subject, text, html });
  return { messageId: info.messageId ?? null };
}
