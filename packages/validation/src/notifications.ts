import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_EVENT_KEYS,
  notificationEvent,
  templatePlaceholders,
} from '@rentflow/types';
import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';

const eventKey = z.enum(NOTIFICATION_EVENT_KEYS, 'Unknown notification');
const channel = z.enum(NOTIFICATION_CHANNELS);

export const notificationTargetSchema = z.object({ event: eventKey, channel });
export type NotificationTarget = z.infer<typeof notificationTargetSchema>;

/** Reports each {{name}} that the event does not provide. */
function unknownPlaceholders(event: string, ...texts: string[]): string[] {
  const allowed = new Set(notificationEvent(event)?.variables ?? []);
  return [...new Set(texts.flatMap(templatePlaceholders))].filter((name) => !allowed.has(name));
}

/** A business's own wording for one event on one channel. */
export const notificationTemplateSchema = z
  .object({
    event: eventKey,
    channel,
    subject: z.string().trim().min(1, 'Write a subject').max(150),
    body: z.string().trim().min(1, 'Write the message').max(4000),
  })
  .superRefine((value, context) => {
    const event = notificationEvent(value.event);
    if (event && !event.channels.includes(value.channel)) {
      context.addIssue({
        code: 'custom',
        path: ['channel'],
        message: 'This notification is not sent on that channel',
      });
    }
    if (value.channel === 'SMS' && value.body.length > 320) {
      context.addIssue({
        code: 'custom',
        path: ['body'],
        message: 'Keep text messages to 320 characters before names are filled in',
      });
    }
    for (const [path, text] of [
      ['subject', value.subject],
      ['body', value.body],
    ] as const) {
      const unknown = unknownPlaceholders(value.event, text);
      if (unknown.length > 0) {
        context.addIssue({
          code: 'custom',
          path: [path],
          message: `This notification has no ${unknown.map((name) => `{{${name}}}`).join(', ')}`,
        });
      }
    }
  });
export type NotificationTemplateInput = z.infer<typeof notificationTemplateSchema>;

/** Switches: for the whole business, or one staff member's own. */
export const notificationSwitchesSchema = z.object({
  switches: z
    .array(z.object({ event: eventKey, channel, enabled: z.boolean() }))
    .min(1)
    .max(200)
    .superRefine((switches, context) => {
      switches.forEach((item, index) => {
        const event = notificationEvent(item.event);
        if (event && !event.channels.includes(item.channel)) {
          context.addIssue({
            code: 'custom',
            path: [index, 'channel'],
            message: 'This notification is not sent on that channel',
          });
        }
      });
    }),
});
export type NotificationSwitchesInput = z.infer<typeof notificationSwitchesSchema>;

export const reminderSettingsSchema = z.object({
  reminderHoursBefore: z
    .number()
    .int()
    .min(1, 'At least one hour')
    .max(168, 'At most seven days (168 hours)'),
});
export type ReminderSettingsInput = z.infer<typeof reminderSettingsSchema>;

export const notificationDeliveryQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['PENDING', 'SENT', 'FAILED', 'SKIPPED']).optional(),
  channel: channel.optional(),
  event: eventKey.optional(),
  audience: z.enum(['STAFF', 'CUSTOMER']).optional(),
});
export type NotificationDeliveryQuery = z.infer<typeof notificationDeliveryQuerySchema>;

export const inboxQuerySchema = paginationQuerySchema.extend({
  unread: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});
export type InboxQuery = z.infer<typeof inboxQuerySchema>;

/** The customer's own choice about reminders. */
export const customerNotificationChoiceSchema = z
  .object({ notifyEmail: z.boolean().optional(), notifySms: z.boolean().optional() })
  .refine((value) => value.notifyEmail !== undefined || value.notifySms !== undefined, {
    message: 'Nothing to change',
  });
export type CustomerNotificationChoiceInput = z.infer<typeof customerNotificationChoiceSchema>;
