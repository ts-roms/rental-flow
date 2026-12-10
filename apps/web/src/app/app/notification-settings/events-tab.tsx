'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type {
  NotificationAudience,
  NotificationChannel,
  NotificationEventSetting,
  NotificationSettings,
} from '@rentflow/types';
import {
  Alert,
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast,
} from '@rentflow/ui';
import { reminderSettingsSchema, type ReminderSettingsInput } from '@rentflow/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import {
  asEventKey,
  AUDIENCE_LABELS,
  CHANNEL_LABELS,
  CHANNEL_ORDER,
} from '@/components/notifications/labels';
import { Switch } from '@/components/storefront-admin/switch';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { errorMessage, numberFieldMessage, reportFormError } from '@/lib/errors';
import { asNumber } from '@/lib/form';
import { queryKeys } from '@/lib/query-keys';

const AUDIENCES: readonly NotificationAudience[] = ['CUSTOMER', 'STAFF'];

const AUDIENCE_DESCRIPTIONS: Record<NotificationAudience, string> = {
  CUSTOMER:
    'Messages about a customer’s own bookings, payments and rentals. Sign-in emails, such as password resets, are always sent and are not listed here.',
  STAFF:
    'Messages for the people who work here. Each person receives only what their role covers, and can switch their own off under Notifications, My preferences.',
};

interface Change {
  event: string;
  channel: NotificationChannel;
  enabled: boolean;
}

/** Puts changed settings where every tab reads them, and refreshes what follows from them. */
function useSettingsSaved(): (settings: NotificationSettings) => void {
  const queryClient = useQueryClient();
  return (settings) => {
    queryClient.setQueryData(queryKeys.notifications.settings, settings);
    // A person's own switches show whether the business sends the notification at all.
    void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.myPreferences });
  };
}

function EventsTable({
  events,
  smsAvailable,
  canManage,
}: {
  events: NotificationEventSetting[];
  smsAvailable: boolean;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const saved = useSettingsSaved();

  const save = useMutation({
    // Only the switch that was moved is sent.
    mutationFn: (change: Change) =>
      api.notifications.setSwitches({
        switches: [{ ...change, event: asEventKey(change.event) }],
      }),
    onSuccess: saved,
    onError: (error) => {
      toast({
        variant: 'error',
        title: 'The notification was not changed',
        description: errorMessage(error),
      });
      // Show what is true now.
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.settings });
    },
  });

  const channels = CHANNEL_ORDER.filter((channel) =>
    events.some((event) => event.channels.some((item) => item.channel === channel)),
  );
  const pending = save.isPending ? save.variables : undefined;

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Notification</TableHead>
          {channels.map((channel) => (
            <TableHead key={channel} className="w-36">
              <span className="flex flex-col">
                {CHANNEL_LABELS[channel]}
                {channel === 'SMS' && !smsAvailable && (
                  <span className="text-xs font-normal text-muted-foreground">Not set up</span>
                )}
              </span>
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {events.map((event) => (
          <TableRow key={event.key}>
            <TableCell>
              <span className="flex flex-col items-start gap-0.5">
                <span className="font-medium">{event.label}</span>
                <span className="text-muted-foreground">{event.description}</span>
                {event.optional && (
                  <Badge className="mt-1">A reminder: customers can switch it off</Badge>
                )}
              </span>
            </TableCell>
            {channels.map((channel) => {
              const setting = event.channels.find((item) => item.channel === channel);
              if (!setting) {
                return (
                  <TableCell key={channel} className="text-muted-foreground">
                    <span aria-hidden="true">—</span>
                    <span className="sr-only">Not available</span>
                  </TableCell>
                );
              }
              const moving = pending?.event === event.key && pending.channel === channel;
              return (
                <TableCell key={channel}>
                  <Switch
                    label={`${event.label}: ${CHANNEL_LABELS[channel].toLowerCase()}`}
                    checked={moving ? pending.enabled : setting.enabled}
                    disabled={!canManage || save.isPending}
                    onChange={(enabled) => save.mutate({ event: event.key, channel, enabled })}
                  />
                </TableCell>
              );
            })}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

type ReminderValues = z.input<typeof reminderSettingsSchema>;

function ReminderCard({
  settings,
  canManage,
}: {
  settings: NotificationSettings;
  canManage: boolean;
}) {
  const { toast } = useToast();
  const saved = useSettingsSaved();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<ReminderValues, unknown, ReminderSettingsInput>({
    resolver: zodResolver(reminderSettingsSchema),
    defaultValues: { reminderHoursBefore: settings.reminderHoursBefore },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const next = await api.notifications.setReminder(values);
      saved(next);
      reset({ reminderHoursBefore: next.reminderHoursBefore });
      toast({ title: 'Reminder time saved' });
    } catch (error) {
      reportFormError(error, setError, { fields: ['reminderHoursBefore'] });
    }
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Reminders</CardTitle>
        <CardDescription>
          How long before a rental starts, and before it is due back, customers are reminded. The
          same time is used for both reminders.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
          <fieldset disabled={!canManage || isSubmitting} className="min-w-0">
            <legend className="sr-only">Reminder time</legend>
            <Field
              label="Hours before"
              hint="Between 1 and 168 hours (7 days). For example, 24 reminds customers a day ahead."
              error={numberFieldMessage(errors.reminderHoursBefore)}
              className="sm:max-w-xs"
            >
              {(props) => (
                <Input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={168}
                  step={1}
                  {...props}
                  {...register('reminderHoursBefore', { setValueAs: asNumber })}
                />
              )}
            </Field>
          </fieldset>
          {canManage && (
            <div>
              <SubmitButton pending={isSubmitting} disabled={!isDirty}>
                Save reminder time
              </SubmitButton>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
}

/** Which notifications go out, and on which channels. */
export function EventsTab({
  settings,
  canManage,
}: {
  settings: NotificationSettings;
  canManage: boolean;
}) {
  return (
    <>
      {!settings.smsAvailable && (
        <Alert variant="warning" title="Text messages are not set up">
          No text-message provider is connected to this installation, so no text messages are sent.
          A notification with its text message switch on is recorded in Sent messages as
          &ldquo;Skipped&rdquo;. Email and in-app messages are not affected.
        </Alert>
      )}

      {AUDIENCES.map((audience) => {
        const events = settings.events.filter((event) => event.audience === audience);
        if (events.length === 0) return null;
        return (
          <Card key={audience}>
            <CardHeader>
              <CardTitle>{AUDIENCE_LABELS[audience]}</CardTitle>
              <CardDescription>{AUDIENCE_DESCRIPTIONS[audience]}</CardDescription>
            </CardHeader>
            <EventsTable
              events={events}
              smsAvailable={settings.smsAvailable}
              canManage={canManage}
            />
          </Card>
        );
      })}

      <ReminderCard settings={settings} canManage={canManage} />
    </>
  );
}
