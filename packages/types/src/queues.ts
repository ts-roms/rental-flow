/** BullMQ queue names. Producers (api) and consumers (worker) share this list. */
export const QUEUES = {
  system: 'system',
  mail: 'mail',
  billing: 'billing',
  bookings: 'bookings',
  notifications: 'notifications',
  maintenance: 'maintenance',
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export const SYSTEM_JOBS = {
  heartbeat: 'heartbeat',
  /** Removes idempotency keys and webhook events nobody can use any more. */
  cleanup: 'cleanup',
} as const;

export const NOTIFICATION_JOBS = {
  /** Delivers messages that are waiting, or due to be tried again. */
  dispatch: 'dispatch',
  /** Writes the reminders that have fallen due: upcoming, due back, overdue. */
  reminders: 'reminders',
} as const;

export const MAINTENANCE_JOBS = {
  /** Raises work orders for preventive schedules that are coming due. */
  raiseDue: 'raise-due',
} as const;

export const BILLING_JOBS = {
  /** Renewals, overdue marking, and expiry for every subscription. */
  cycle: 'cycle',
} as const;

export const BOOKING_JOBS = {
  /** Expires pending bookings whose hold has run out and releases their units. */
  expireHolds: 'expire-holds',
} as const;

export const MAIL_JOBS = {
  send: 'send',
} as const;

/** A fully rendered email. The API renders; the worker only delivers. */
export interface SendMailJob {
  to: string;
  subject: string;
  text: string;
  html: string;
}
