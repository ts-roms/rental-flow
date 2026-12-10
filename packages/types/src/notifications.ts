import type { PermissionKey } from './access.js';

export type NotificationChannel = 'EMAIL' | 'SMS' | 'IN_APP';
export type NotificationStatus = 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED';
export type NotificationAudience = 'STAFF' | 'CUSTOMER';

export const NOTIFICATION_CHANNELS = ['EMAIL', 'SMS', 'IN_APP'] as const;

/** A message is given up on after this many delivery attempts. */
export const NOTIFICATION_MAX_ATTEMPTS = 5;

export interface NotificationEventDefinition {
  key: string;
  label: string;
  /** When it is sent, in plain words. */
  description: string;
  audience: NotificationAudience;
  /** Channels it can go out on. */
  channels: readonly NotificationChannel[];
  /** Channels that are on until the business says otherwise. */
  defaultChannels: readonly NotificationChannel[];
  /**
   * Staff events: who receives it. A permission means every active member who
   * holds it (and reaches the branch); null means the people named when it is
   * raised, such as the person a job was assigned to.
   */
  permission: PermissionKey | null;
  /** Customer events: a reminder the customer may switch off for themselves. */
  optional: boolean;
  /** Names that may appear in the wording as {{name}}. */
  variables: readonly string[];
  subject: string;
  /** Email wording. Blank lines separate paragraphs. */
  body: string;
  /** One or two sentences, for text messages and the in-app list. */
  short: string;
}

const CUSTOMER_CHANNELS = ['EMAIL', 'SMS', 'IN_APP'] as const;
const CUSTOMER_DEFAULT = ['EMAIL', 'IN_APP'] as const;
const STAFF_CHANNELS = ['IN_APP', 'EMAIL'] as const;

const customer = (
  definition: Omit<
    NotificationEventDefinition,
    'audience' | 'channels' | 'defaultChannels' | 'permission' | 'optional'
  > & { optional?: boolean },
): NotificationEventDefinition => ({
  audience: 'CUSTOMER',
  channels: CUSTOMER_CHANNELS,
  defaultChannels: CUSTOMER_DEFAULT,
  permission: null,
  optional: false,
  ...definition,
});

const staff = (
  definition: Omit<
    NotificationEventDefinition,
    'audience' | 'channels' | 'defaultChannels' | 'optional'
  > & { defaultChannels?: readonly NotificationChannel[] },
): NotificationEventDefinition => ({
  audience: 'STAFF',
  channels: STAFF_CHANNELS,
  defaultChannels: ['IN_APP'],
  optional: false,
  ...definition,
});

/**
 * Every message the application sends about day-to-day business, with the
 * wording used until a business writes its own. Sign-in emails (verification,
 * password reset, invitations) are not here: they are always sent.
 */
export const NOTIFICATION_EVENTS = [
  customer({
    key: 'booking.received',
    label: 'Booking received',
    description: 'A booking was made and is waiting to be confirmed.',
    variables: ['business', 'customerName', 'reference', 'items', 'startsAt', 'endsAt', 'total'],
    subject: 'We received your booking {{reference}}',
    body: 'Hello {{customerName}},\n\nThank you for booking with {{business}}. We received your booking {{reference}} for {{items}}, from {{startsAt}} to {{endsAt}}. The total is {{total}}.\n\nIt is not confirmed yet. We will let you know as soon as it is.',
    short: '{{business}}: we received your booking {{reference}}. It is not confirmed yet.',
  }),
  customer({
    key: 'booking.confirmed',
    label: 'Booking confirmed',
    description: 'A booking was confirmed.',
    variables: ['business', 'customerName', 'reference', 'items', 'startsAt', 'endsAt', 'total'],
    subject: 'Your booking {{reference}} is confirmed',
    body: 'Hello {{customerName}},\n\nYour booking {{reference}} with {{business}} is confirmed: {{items}}, from {{startsAt}} to {{endsAt}}. The total is {{total}}.\n\nWe look forward to seeing you.',
    short: '{{business}}: booking {{reference}} is confirmed for {{startsAt}}.',
  }),
  customer({
    key: 'booking.cancelled',
    label: 'Booking cancelled',
    description: 'A booking was cancelled or turned down.',
    variables: ['business', 'customerName', 'reference', 'startsAt', 'reason'],
    subject: 'Your booking {{reference}} was cancelled',
    body: 'Hello {{customerName}},\n\nYour booking {{reference}} with {{business}}, which was to start on {{startsAt}}, has been cancelled.\n\nReason given: {{reason}}\n\nIf you paid anything towards it, we will be in touch about the refund that applies.',
    short: '{{business}}: booking {{reference}} was cancelled.',
  }),
  customer({
    key: 'payment.received',
    label: 'Payment received',
    description: 'A payment was recorded or confirmed.',
    variables: ['business', 'customerName', 'reference', 'amount', 'method'],
    subject: 'We received your payment of {{amount}}',
    body: 'Hello {{customerName}},\n\n{{business}} received your payment of {{amount}} ({{method}}) for booking {{reference}}. Thank you.',
    short: '{{business}}: we received {{amount}} for booking {{reference}}. Thank you.',
  }),
  customer({
    key: 'payment.failed',
    label: 'Payment failed',
    description: 'An online payment did not go through, or a payment was rejected.',
    variables: ['business', 'customerName', 'reference', 'amount'],
    subject: 'Your payment of {{amount}} did not go through',
    body: 'Hello {{customerName}},\n\nYour payment of {{amount}} for booking {{reference}} with {{business}} did not go through. Nothing was charged.\n\nPlease try again, or contact us if you need help.',
    short: '{{business}}: your payment of {{amount}} for {{reference}} did not go through.',
  }),
  customer({
    key: 'rental.upcoming',
    label: 'Upcoming rental reminder',
    description: 'A confirmed booking is about to start.',
    optional: true,
    variables: ['business', 'customerName', 'reference', 'items', 'startsAt', 'branch'],
    subject: 'Reminder: your booking {{reference}} starts {{startsAt}}',
    body: 'Hello {{customerName}},\n\nThis is a reminder that your booking {{reference}} with {{business}} ({{items}}) starts on {{startsAt}} at {{branch}}.',
    short: '{{business}}: booking {{reference}} starts {{startsAt}} at {{branch}}.',
  }),
  customer({
    key: 'rental.due',
    label: 'Return due reminder',
    description: 'A rental is about to be due back.',
    optional: true,
    variables: ['business', 'customerName', 'reference', 'dueAt', 'branch'],
    subject: 'Reminder: rental {{reference}} is due back {{dueAt}}',
    body: 'Hello {{customerName}},\n\nYour rental {{reference}} from {{business}} is due back on {{dueAt}} at {{branch}}.\n\nIf you need more time, please ask us before then.',
    short: '{{business}}: rental {{reference}} is due back {{dueAt}}.',
  }),
  customer({
    key: 'rental.overdue',
    label: 'Rental overdue',
    description: 'A rental was not returned by its due time.',
    variables: ['business', 'customerName', 'reference', 'dueAt', 'branch'],
    subject: 'Rental {{reference}} is overdue',
    body: 'Hello {{customerName}},\n\nYour rental {{reference}} from {{business}} was due back on {{dueAt}} and has not been returned. Late fees may apply.\n\nPlease return it to {{branch}} or contact us as soon as you can.',
    short: '{{business}}: rental {{reference}} was due {{dueAt}}. Please return it or contact us.',
  }),
  customer({
    key: 'rental.returned',
    label: 'Return completed',
    description: 'A rental was returned and checked in.',
    variables: ['business', 'customerName', 'reference', 'returnedAt'],
    subject: 'Rental {{reference}} was returned',
    body: 'Hello {{customerName}},\n\n{{business}} checked in your rental {{reference}} on {{returnedAt}}. Thank you.\n\nIf there is anything left to settle, we will let you know.',
    short: '{{business}}: rental {{reference}} was returned. Thank you.',
  }),
  customer({
    key: 'deposit.refunded',
    label: 'Deposit refunded',
    description: 'A security deposit, or part of it, was given back.',
    variables: ['business', 'customerName', 'reference', 'amount'],
    subject: 'Your deposit of {{amount}} was refunded',
    body: 'Hello {{customerName}},\n\n{{business}} refunded {{amount}} of your security deposit for booking {{reference}}.',
    short: '{{business}}: {{amount}} of your deposit for {{reference}} was refunded.',
  }),
  customer({
    key: 'request.answered',
    label: 'Request answered',
    description: 'Staff answered a request the customer sent from their account.',
    variables: ['business', 'customerName', 'reference', 'outcome', 'answer'],
    subject: '{{business}} answered your request',
    body: 'Hello {{customerName}},\n\n{{business}} answered your request about {{reference}}: {{outcome}}.\n\n{{answer}}',
    short: '{{business}} answered your request about {{reference}}: {{outcome}}.',
  }),
  staff({
    key: 'booking.new',
    label: 'New booking',
    description: 'A customer booked online, or staff made a booking.',
    permission: 'bookings.read',
    variables: ['business', 'customerName', 'reference', 'items', 'startsAt', 'endsAt', 'channel'],
    subject: 'New booking {{reference}} from {{customerName}}',
    body: 'A new booking came in ({{channel}}).\n\n{{reference}}: {{customerName}}, {{items}}, from {{startsAt}} to {{endsAt}}.',
    short: '{{customerName}} booked {{items}} for {{startsAt}}.',
  }),
  staff({
    key: 'booking.cancelled_by_customer',
    label: 'Booking cancelled by the customer',
    description: 'A customer cancelled their own booking from their account.',
    permission: 'bookings.read',
    variables: ['business', 'customerName', 'reference', 'startsAt'],
    subject: '{{customerName}} cancelled booking {{reference}}',
    body: '{{customerName}} cancelled booking {{reference}}, which was to start on {{startsAt}}. Its units are free again.',
    short: '{{customerName}} cancelled booking {{reference}} ({{startsAt}}).',
  }),
  staff({
    key: 'request.new',
    label: 'New customer request',
    description: 'A customer sent a request from their account.',
    permission: 'bookings.manage',
    variables: ['business', 'customerName', 'reference', 'requestType'],
    subject: 'New request from {{customerName}}',
    body: '{{customerName}} sent a request ({{requestType}}) about {{reference}}. It is waiting for an answer.',
    short: '{{customerName}} sent a request ({{requestType}}) about {{reference}}.',
  }),
  staff({
    key: 'rental.overdue_staff',
    label: 'Rental overdue',
    description: 'A rental passed its due time without being returned.',
    permission: 'rentals.read',
    variables: ['business', 'customerName', 'reference', 'dueAt', 'branch'],
    subject: 'Rental {{reference}} is overdue',
    body: 'Rental {{reference}} ({{customerName}}) was due back at {{branch}} on {{dueAt}} and has not been returned.',
    short: 'Rental {{reference}} ({{customerName}}) was due {{dueAt}}.',
  }),
  staff({
    key: 'maintenance.assigned',
    label: 'Maintenance assigned',
    description: 'A work order was assigned to someone.',
    permission: null,
    defaultChannels: ['IN_APP', 'EMAIL'],
    variables: ['business', 'number', 'title', 'unit', 'plannedStart', 'priority'],
    subject: 'Work order {{number}} was assigned to you',
    body: 'Work order {{number}} was assigned to you.\n\n{{title}} on {{unit}}, planned for {{plannedStart}}. Priority: {{priority}}.',
    short: '{{number}}: {{title}} on {{unit}}, planned for {{plannedStart}}.',
  }),
  staff({
    key: 'document.expiring',
    label: 'Customer document expiring',
    description: 'A customer document on file expires within two weeks.',
    permission: 'customers.manage',
    variables: ['business', 'customerName', 'document', 'expiresOn'],
    subject: 'A document of {{customerName}} expires on {{expiresOn}}',
    body: 'The {{document}} on file for {{customerName}} expires on {{expiresOn}}. Ask for a current one before their next rental.',
    short: '{{document}} of {{customerName}} expires on {{expiresOn}}.',
  }),
  staff({
    key: 'subscription.expiring',
    label: 'Subscription ending',
    description: 'The trial or subscription is about to end, or has ended.',
    permission: 'billing.read',
    defaultChannels: ['IN_APP', 'EMAIL'],
    variables: ['business', 'detail'],
    subject: 'The RentFlow subscription of {{business}} needs attention',
    body: '{{detail}}\n\nOpen Billing in RentFlow to review the subscription.',
    short: '{{detail}}',
  }),
  staff({
    key: 'subscription.payment_failed',
    label: 'Subscription payment overdue',
    description: 'A subscription invoice was not paid in time.',
    permission: 'billing.read',
    defaultChannels: ['IN_APP', 'EMAIL'],
    variables: ['business', 'detail'],
    subject: 'A RentFlow invoice of {{business}} is overdue',
    body: '{{detail}}\n\nOpen Billing in RentFlow to settle it.',
    short: '{{detail}}',
  }),
] as const satisfies readonly NotificationEventDefinition[];

export type NotificationEventKey = (typeof NOTIFICATION_EVENTS)[number]['key'];

export const NOTIFICATION_EVENT_KEYS = NOTIFICATION_EVENTS.map((event) => event.key) as [
  NotificationEventKey,
  ...NotificationEventKey[],
];

export function notificationEvent(key: string): NotificationEventDefinition | undefined {
  return NOTIFICATION_EVENTS.find((event) => event.key === key);
}

const PLACEHOLDER = /\{\{\s*([a-zA-Z][a-zA-Z0-9]*)\s*\}\}/g;

/** The names used as {{name}} in a piece of wording. */
export function templatePlaceholders(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((match) => match[1] as string))];
}

/** Fills {{name}} from the values given. A name with no value becomes nothing. */
export function renderTemplate(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(PLACEHOLDER, (_match, name: string) => values[name] ?? '');
}

/** The wording built into the application for one event on one channel. */
export function defaultTemplate(
  event: NotificationEventDefinition,
  channel: NotificationChannel,
): { subject: string; body: string } {
  return channel === 'EMAIL'
    ? { subject: event.subject, body: event.body }
    : { subject: event.label, body: event.short };
}

// --- API shapes --------------------------------------------------------------------

/** One message in somebody's in-app list. */
export interface InboxNotification {
  id: string;
  event: string;
  subject: string;
  body: string;
  /** A path inside the web application, or empty. */
  link: string;
  readAt: string | null;
  createdAt: string;
}

export interface InboxSummary {
  unread: number;
}

/** One message as the business sees it in the delivery log. */
export interface NotificationDelivery {
  id: string;
  event: string;
  eventLabel: string;
  channel: NotificationChannel;
  audience: NotificationAudience;
  /** Who it was for: a name, with the address it went to when there is one. */
  recipientName: string;
  recipient: string;
  subject: string;
  status: NotificationStatus;
  attempts: number;
  lastError: string;
  sentAt: string | null;
  createdAt: string;
}

export interface NotificationAttempt {
  attempt: number;
  ok: boolean;
  detail: string;
  createdAt: string;
}

export interface NotificationDeliveryDetail extends NotificationDelivery {
  body: string;
  attemptLog: NotificationAttempt[];
}

export interface NotificationChannelSetting {
  channel: NotificationChannel;
  enabled: boolean;
  /** True when the business wrote its own wording. */
  customised: boolean;
  subject: string;
  body: string;
  defaultSubject: string;
  defaultBody: string;
}

export interface NotificationEventSetting {
  key: string;
  label: string;
  description: string;
  audience: NotificationAudience;
  optional: boolean;
  variables: string[];
  channels: NotificationChannelSetting[];
}

export interface NotificationSettings {
  events: NotificationEventSetting[];
  /** Hours before a rental starts, and before it is due, that customers are reminded. */
  reminderHoursBefore: number;
  /** False when no text-message provider is set up on this installation. */
  smsAvailable: boolean;
}

/** A staff member's own switches, for the events they could receive. */
export interface MyNotificationPreference {
  key: string;
  label: string;
  description: string;
  channels: { channel: NotificationChannel; enabled: boolean; businessEnabled: boolean }[];
}

export interface NotificationPreview {
  subject: string;
  body: string;
}

/** What the worker needs to deliver a text message. */
export interface SmsMessage {
  to: string;
  text: string;
}
