import type { SendMailJob } from '@rentflow/types';

type Message = Omit<SendMailJob, 'to'>;

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

interface Layout {
  subject: string;
  greeting: string;
  paragraphs: string[];
  action?: { label: string; url: string };
  footer: string;
}

/** One plain layout for every transactional message, in text and HTML. */
function render({ subject, greeting, paragraphs, action, footer }: Layout): Message {
  const text = [
    greeting,
    ...paragraphs,
    ...(action ? [`${action.label}: ${action.url}`] : []),
    footer,
  ].join('\n\n');

  const html = [
    '<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:15px;line-height:1.5;color:#111827;max-width:520px">',
    `<p>${escapeHtml(greeting)}</p>`,
    ...paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`),
    ...(action
      ? [
          `<p><a href="${escapeHtml(action.url)}" style="display:inline-block;padding:10px 16px;border-radius:6px;background:#2563eb;color:#ffffff;text-decoration:none">${escapeHtml(action.label)}</a></p>`,
          `<p style="font-size:13px;color:#6b7280">Or open this address: ${escapeHtml(action.url)}</p>`,
        ]
      : []),
    `<p style="font-size:13px;color:#6b7280">${escapeHtml(footer)}</p>`,
    '</div>',
  ].join('');

  return { subject, text, html };
}

export function verificationEmail(input: { firstName: string; url: string }): Message {
  return render({
    subject: 'Confirm your email address for RentFlow',
    greeting: `Hi ${input.firstName},`,
    paragraphs: ['Confirm this email address to finish setting up your RentFlow account.'],
    action: { label: 'Confirm email address', url: input.url },
    footer: 'This link expires in 24 hours. If you did not create an account, ignore this email.',
  });
}

export function passwordResetEmail(input: { firstName: string; url: string }): Message {
  return render({
    subject: 'Reset your RentFlow password',
    greeting: `Hi ${input.firstName},`,
    paragraphs: ['We received a request to reset the password for your RentFlow account.'],
    action: { label: 'Choose a new password', url: input.url },
    footer:
      'This link expires in 1 hour and can be used once. If you did not ask for it, ignore this email; your password stays the same.',
  });
}

export function passwordChangedEmail(input: { firstName: string }): Message {
  return render({
    subject: 'Your RentFlow password was changed',
    greeting: `Hi ${input.firstName},`,
    paragraphs: [
      'The password for your RentFlow account was just changed, and other devices were signed out.',
    ],
    footer:
      'If this was not you, reset your password now from the sign-in page and contact your administrator.',
  });
}

export function invitationEmail(input: {
  tenantName: string;
  roleName: string;
  inviterName: string;
  url: string;
}): Message {
  return render({
    subject: `You have been invited to ${input.tenantName} on RentFlow`,
    greeting: 'Hello,',
    paragraphs: [
      `${input.inviterName} invited you to join ${input.tenantName} on RentFlow as ${input.roleName}.`,
    ],
    action: { label: 'Accept invitation', url: input.url },
    footer:
      'This invitation expires in 7 days. If you were not expecting it, you can ignore this email.',
  });
}

export function tenantStatusEmail(input: {
  tenantName: string;
  status: 'APPROVED' | 'SUSPENDED' | 'REACTIVATED';
  reason?: string;
  url: string;
}): Message {
  const copy = {
    APPROVED: {
      subject: `${input.tenantName} is approved on RentFlow`,
      paragraphs: [`${input.tenantName} has been approved. You can sign in and start setting up.`],
    },
    SUSPENDED: {
      subject: `${input.tenantName} has been suspended on RentFlow`,
      paragraphs: [
        `Access to ${input.tenantName} has been suspended.`,
        ...(input.reason ? [`Reason: ${input.reason}`] : []),
        'Your data is kept. Contact RentFlow support to resolve this.',
      ],
    },
    REACTIVATED: {
      subject: `${input.tenantName} is active again on RentFlow`,
      paragraphs: [`Access to ${input.tenantName} has been restored.`],
    },
  }[input.status];
  return render({
    subject: copy.subject,
    greeting: 'Hello,',
    paragraphs: copy.paragraphs,
    ...(input.status === 'SUSPENDED' ? {} : { action: { label: 'Open RentFlow', url: input.url } }),
    footer: 'You receive this because you are an owner of this business on RentFlow.',
  });
}
