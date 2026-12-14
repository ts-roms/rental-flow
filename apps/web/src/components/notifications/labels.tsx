import type {
  NotificationAudience,
  NotificationChannel,
  NotificationEventKey,
  NotificationStatus,
} from '@rentflow/types';
import { Badge, type BadgeProps } from '@rentflow/ui';
import { Bell, Mail, MessageSquareText, type LucideIcon } from 'lucide-react';

/** The order channels are shown in, wherever several appear side by side. */
export const CHANNEL_ORDER: readonly NotificationChannel[] = ['EMAIL', 'SMS', 'IN_APP'];

export const CHANNEL_LABELS: Record<NotificationChannel, string> = {
  EMAIL: 'Email',
  SMS: 'Text message',
  IN_APP: 'In the app',
};

export const CHANNEL_ICONS: Record<NotificationChannel, LucideIcon> = {
  EMAIL: Mail,
  SMS: MessageSquareText,
  IN_APP: Bell,
};

export const AUDIENCE_LABELS: Record<NotificationAudience, string> = {
  CUSTOMER: 'To customers',
  STAFF: 'To your team',
};

export const DELIVERY_STATUSES: readonly NotificationStatus[] = [
  'PENDING',
  'SENT',
  'FAILED',
  'SKIPPED',
];

export const DELIVERY_STATUS_LABELS: Record<NotificationStatus, string> = {
  PENDING: 'Waiting to be sent',
  SENT: 'Sent',
  FAILED: 'Failed',
  SKIPPED: 'Skipped',
};

const STATUS_VARIANTS: Record<NotificationStatus, BadgeProps['variant']> = {
  PENDING: 'info',
  SENT: 'success',
  FAILED: 'danger',
  SKIPPED: 'warning',
};

export function DeliveryStatusBadge({ status }: { status: NotificationStatus }) {
  return <Badge variant={STATUS_VARIANTS[status]}>{DELIVERY_STATUS_LABELS[status]}</Badge>;
}

/**
 * A link carried by a staff message, if it may be followed: a path inside this
 * application. Anything that could lead to another site is refused.
 */
export function safeAppLink(link: string): string | null {
  if (!link.startsWith('/') || link.startsWith('//') || link.includes('\\')) return null;
  return link;
}

/**
 * The name of a notification as the API's inputs type it. The names shown on
 * these screens all come from the API, which checks them again when they are sent back.
 */
export function asEventKey(key: string): NotificationEventKey {
  return key as NotificationEventKey;
}
