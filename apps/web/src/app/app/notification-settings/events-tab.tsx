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
  Field,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  useToast,
} from '@rentflow/ui';
import { reminderSettingsSchema, type ReminderSettingsInput } from '@rentflow/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlarmClock, BellOff, Briefcase, UsersRound, type LucideIcon } from 'lucide-react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import {
  asEventKey,
  AUDIENCE_LABELS,
  CHANNEL_ICONS,
  CHANNEL_LABELS,
  CHANNEL_ORDER,
} from '@/components/notifications/labels';
import { IconCardHeader } from '@/components/icon-card-header';
import { Switch } from '@/components/storefront-admin/switch';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { errorMessage, numberFieldMessage, reportFormError } from '@/lib/errors';
import { asNumber } from '@/lib/form';
import { queryKeys } from '@/lib/query-keys';

const AUDIENCES: readonly NotificationAudience[] = ['CUSTOMER', 'STAFF'];

const AUDIENCE_ICONS: Record<NotificationAudience, LucideIcon> = {
  CUSTOMER: UsersRound,
  STAFF: Briefcase,
};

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

  const switchFor = (event: NotificationEventSetting, channel: NotificationChannel) => {
    const setting = event.channels.find((item) => item.channel === channel);
    if (!setting) return null;
    const moving = pending?.event === event.key && pending.channel === channel;
    return (
      <Switch
        label={`${event.label}: ${CHANNEL_LABELS[channel].toLowerCase()}`}
        checked={moving ? pending.enabled : setting.enabled}
        disabled={!canManage || save.isPending}
        onChange={(enabled) => save.mutate({ event: event.key, channel, enabled })}
      />
    );
  };

  return (
    <>
      {/* On a phone each notification lists its switches under it; the table needs more room. */}
      <ul className="flex flex-col divide-y divide-border border-t border-border sm:hidden">
        {events.map((event) => (
          <li key={event.key} className="flex flex-col gap-3 px-5 py-4">
            <span className="flex flex-col items-start gap-0.5 text-sm">
              <span className="font-medium">{event.label}</span>
              <span className="text-muted-foreground">{event.description}</span>
              {event.optional && (
                <Badge className="mt-1">
                  <BellOff aria-hidden="true" className="size-3" />A reminder: customers can switch
                  it off
                </Badge>
              )}
            </span>
            <span className="flex flex-col gap-2">
              {channels.map((channel) => {
                const control = switchFor(event, channel);
                if (!control) return null;
                const Icon = CHANNEL_ICONS[channel];
                return (
                  <span
                    key={channel}
                    className="flex items-center justify-between gap-3 rounded-lg bg-muted/40 px-3 py-2 text-sm"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
                      {CHANNEL_LABELS[channel]}
                      {channel === 'SMS' && !smsAvailable && (
                        <span className="text-xs text-warning">Not set up</span>
                      )}
                    </span>
                    {control}
                  </span>
                );
              })}
            </span>
          </li>
        ))}
      </ul>
      <div className="hidden sm:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Notification</TableHead>
              {channels.map((channel) => (
                <TableHead key={channel} className="w-32 text-center">
                  <span className="inline-flex flex-col items-center gap-0.5">
                    <span className="inline-flex items-center gap-1.5">
                      {(() => {
                        const Icon = CHANNEL_ICONS[channel];
                        return <Icon aria-hidden="true" className="size-4" />;
                      })()}
                      {CHANNEL_LABELS[channel]}
                    </span>
                    {channel === 'SMS' && !smsAvailable && (
                      <span className="text-xs font-normal text-warning">Not set up</span>
                    )}
                  </span>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {events.map((event) => (
              <TableRow key={event.key}>
                <TableCell className="min-w-56">
                  <span className="flex flex-col items-start gap-0.5">
                    <span className="font-medium">{event.label}</span>
                    <span className="text-muted-foreground">{event.description}</span>
                    {event.optional && (
                      <Badge className="mt-1">
                        <BellOff aria-hidden="true" className="size-3" />A reminder: customers can
                        switch it off
                      </Badge>
                    )}
                  </span>
                </TableCell>
                {channels.map((channel) => {
                  const setting = event.channels.find((item) => item.channel === channel);
                  if (!setting) {
                    return (
                      <TableCell key={channel} className="text-center text-muted-foreground">
                        <span aria-hidden="true">—</span>
                        <span className="sr-only">Not available</span>
                      </TableCell>
                    );
                  }
                  return (
                    <TableCell
                      key={channel}
                      className={cn(
                        'text-center [&>*]:inline-flex',
                        channel === 'SMS' && !smsAvailable && 'bg-muted/40',
                      )}
                    >
                      {switchFor(event, channel)}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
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
      <IconCardHeader
        icon={AlarmClock}
        title="Reminders"
        description="How long before a rental starts, and before it is due back, customers are reminded. The same time is used for both reminders."
      />
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
          <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
            <fieldset disabled={!canManage || isSubmitting} className="min-w-0">
              <legend className="sr-only">Reminder time</legend>
              <Field
                label="Hours before"
                hint="Between 1 and 168 hours (7 days). For example, 24 reminds customers a day ahead."
                error={numberFieldMessage(errors.reminderHoursBefore)}
                className="sm:max-w-xs"
              >
                {(props) => (
                  <span className="flex items-center gap-2">
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={168}
                      step={1}
                      {...props}
                      className="w-28"
                      {...register('reminderHoursBefore', { setValueAs: asNumber })}
                    />
                    <span className="text-sm text-muted-foreground">hours ahead</span>
                  </span>
                )}
              </Field>
            </fieldset>
            {canManage && (
              <SubmitButton pending={isSubmitting} disabled={!isDirty} className="sm:mt-[1.375rem]">
                Save reminder time
              </SubmitButton>
            )}
          </div>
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
  const switches = settings.events.flatMap((event) => event.channels);
  const channels = CHANNEL_ORDER.filter((channel) =>
    switches.some((item) => item.channel === channel),
  );

  return (
    <>
      <div className={cn('grid gap-3', channels.length > 2 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
        {channels.map((channel) => {
          const all = switches.filter((item) => item.channel === channel);
          const on = all.filter((item) => item.enabled).length;
          const Icon = CHANNEL_ICONS[channel];
          const unavailable = channel === 'SMS' && !settings.smsAvailable;
          return (
            <div
              key={channel}
              className={cn(
                'flex items-center gap-3 rounded-xl border bg-card p-4',
                unavailable ? 'border-warning/40 bg-warning/5' : 'border-border',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'inline-flex size-10 shrink-0 items-center justify-center rounded-lg',
                  unavailable
                    ? 'bg-warning/15 text-warning'
                    : on > 0
                      ? 'bg-primary/10 text-primary'
                      : 'bg-muted text-muted-foreground',
                )}
              >
                <Icon className="size-5" />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-xs text-muted-foreground">{CHANNEL_LABELS[channel]}</span>
                <span className="font-semibold tabular-nums">
                  {unavailable ? 'Not set up' : `${on} of ${all.length} switched on`}
                </span>
              </span>
            </div>
          );
        })}
      </div>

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
            <IconCardHeader
              icon={AUDIENCE_ICONS[audience]}
              title={AUDIENCE_LABELS[audience]}
              description={AUDIENCE_DESCRIPTIONS[audience]}
              aside={
                <Badge>
                  {events.length} {events.length === 1 ? 'notification' : 'notifications'}
                </Badge>
              }
            />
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
