'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type {
  NotificationAudience,
  NotificationChannel,
  NotificationChannelSetting,
  NotificationEventSetting,
  NotificationPreview,
  NotificationSettings,
} from '@rentflow/types';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Dialog,
  EmptyState,
  Field,
  Input,
  RadioGroup,
  Select,
  Spinner,
  Textarea,
  useToast,
} from '@rentflow/ui';
import { notificationTemplateSchema, type NotificationTemplateInput } from '@rentflow/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BellOff, Eye } from 'lucide-react';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useUrlView } from '@/components/list/use-url-view';
import {
  asEventKey,
  AUDIENCE_LABELS,
  CHANNEL_LABELS,
  CHANNEL_ORDER,
} from '@/components/notifications/labels';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { errorMessage, reportFormError } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice } from '@/lib/url-state';

const AUDIENCES: readonly NotificationAudience[] = ['CUSTOMER', 'STAFF'];
const SMS_MAX_LENGTH = 320;

const SUBJECT_LABELS: Record<NotificationChannel, string> = {
  EMAIL: 'Subject',
  SMS: 'Title',
  IN_APP: 'Title',
};

const SUBJECT_HINTS: Record<NotificationChannel, string> = {
  EMAIL: 'The subject line of the email.',
  SMS: 'Text messages have no subject. This is only the title shown in lists, such as Sent messages; the customer receives the message below.',
  IN_APP:
    'In-app messages have no subject line. This is only the title shown in the list of messages.',
};

const BODY_HINTS: Record<NotificationChannel, string> = {
  EMAIL: 'Leave an empty line between paragraphs.',
  SMS: `One or two sentences. At most ${SMS_MAX_LENGTH} characters, counted before the names are filled in.`,
  IN_APP: 'One or two sentences work best.',
};

type WordingField = 'subject' | 'body';

function findSetting(
  settings: NotificationSettings,
  eventKey: string,
  channel: NotificationChannel,
): NotificationChannelSetting | undefined {
  return settings.events
    .find((event) => event.key === eventKey)
    ?.channels.find((item) => item.channel === channel);
}

function PreviewDialog({
  preview,
  channel,
  onClose,
}: {
  preview: NotificationPreview | null;
  channel: NotificationChannel;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={preview !== null}
      onClose={onClose}
      size="lg"
      title={`Preview: ${CHANNEL_LABELS[channel].toLowerCase()}`}
      description="Filled in with example values. Nothing was saved or sent."
    >
      {preview && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <h3 className="text-sm font-semibold">{SUBJECT_LABELS[channel]}</h3>
            <p className="break-words rounded-md border border-border bg-muted px-3 py-2 text-sm">
              {preview.subject}
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            <h3 className="text-sm font-semibold">Message</h3>
            <div className="flex flex-col gap-3 rounded-md border border-border px-3 py-2 text-sm">
              {/* An empty line starts a new paragraph, as it does in the message that is sent. */}
              {preview.body.split(/\n\s*\n/).map((paragraph, index) => (
                <p key={index} className="whitespace-pre-line break-words">
                  {paragraph}
                </p>
              ))}
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function WordingForm({
  event,
  setting,
  canManage,
}: {
  event: NotificationEventSetting;
  setting: NotificationChannelSetting;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const channel = setting.channel;
  /** The field the cursor was last in, which is where a name is inserted. */
  const lastFocused = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<NotificationPreview | null>(null);
  const [askingReset, setAskingReset] = useState(false);

  const {
    register,
    handleSubmit,
    setError,
    setValue,
    getValues,
    reset,
    watch,
    formState: { errors, isSubmitting, isDirty, isSubmitted },
  } = useForm<NotificationTemplateInput>({
    resolver: zodResolver(notificationTemplateSchema),
    defaultValues: {
      event: asEventKey(event.key),
      channel,
      subject: setting.subject,
      body: setting.body,
    },
  });
  const bodyLength = watch('body').length;

  /** Shows the saved settings everywhere and starts the form again from them. */
  function applySaved(settings: NotificationSettings) {
    queryClient.setQueryData(queryKeys.notifications.settings, settings);
    const next = findSetting(settings, event.key, channel);
    if (next) {
      reset({
        event: asEventKey(event.key),
        channel,
        subject: next.subject,
        body: next.body,
      });
    }
  }

  const onSave = handleSubmit(async (values) => {
    try {
      applySaved(await api.notifications.saveTemplate(values));
      toast({ title: 'Wording saved', description: `${event.label}, ${CHANNEL_LABELS[channel]}` });
    } catch (error) {
      reportFormError(error, setError, { fields: ['subject', 'body'] });
    }
  });

  const onPreview = handleSubmit(async (values) => {
    setPreviewing(true);
    try {
      setPreview(await api.notifications.previewTemplate(values));
    } catch (error) {
      reportFormError(error, setError, { fields: ['subject', 'body'] });
    } finally {
      setPreviewing(false);
    }
  });

  const restore = useMutation({
    mutationFn: () => api.notifications.resetTemplate({ event: asEventKey(event.key), channel }),
    onSuccess: (settings) => {
      applySaved(settings);
      setAskingReset(false);
      toast({
        title: 'Built-in wording is used again',
        description: `${event.label}, ${CHANNEL_LABELS[channel]}`,
      });
    },
  });

  function insert(name: string) {
    const token = `{{${name}}}`;
    const element = lastFocused.current;
    const field: WordingField = element?.name === 'subject' ? 'subject' : 'body';
    const current = getValues(field);
    // With no field chosen yet, the name goes at the end of the message.
    const start = element?.selectionStart ?? current.length;
    const end = element?.selectionEnd ?? start;
    setValue(field, current.slice(0, start) + token + current.slice(end), {
      shouldDirty: true,
      shouldValidate: isSubmitted,
    });
    if (element) {
      const caret = start + token.length;
      // After the new text is in the field, put the cursor behind the inserted name.
      requestAnimationFrame(() => {
        element.focus();
        element.setSelectionRange(caret, caret);
      });
    }
  }

  const locked = !canManage || isSubmitting || restore.isPending;
  const tooLong = channel === 'SMS' && bodyLength > SMS_MAX_LENGTH;
  const formError = errors.root?.message ?? errors.channel?.message ?? errors.event?.message;

  return (
    <>
      <form onSubmit={onSave} noValidate className="flex flex-col gap-5">
        {formError && <Alert variant="danger">{formError}</Alert>}

        {/* A disabled fieldset disables every control inside it. */}
        <fieldset disabled={locked} className="flex min-w-0 flex-col gap-5">
          <legend className="sr-only">
            Wording of {event.label}, {CHANNEL_LABELS[channel].toLowerCase()}
          </legend>

          <Field
            label={SUBJECT_LABELS[channel]}
            hint={SUBJECT_HINTS[channel]}
            error={errors.subject?.message}
          >
            {(props) => (
              <Input
                autoComplete="off"
                maxLength={150}
                {...props}
                {...register('subject')}
                onFocus={(focus) => {
                  lastFocused.current = focus.currentTarget;
                }}
              />
            )}
          </Field>

          <Field
            label="Message"
            hint={
              <span className="flex flex-wrap justify-between gap-x-4">
                <span>{BODY_HINTS[channel]}</span>
                {channel === 'SMS' && (
                  <span
                    className={
                      tooLong ? 'font-medium text-destructive tabular-nums' : 'tabular-nums'
                    }
                  >
                    {bodyLength} of {SMS_MAX_LENGTH} characters
                  </span>
                )}
              </span>
            }
            error={errors.body?.message}
          >
            {(props) => (
              <Textarea
                rows={channel === 'EMAIL' ? 10 : 4}
                maxLength={4000}
                {...props}
                {...register('body')}
                onFocus={(focus) => {
                  lastFocused.current = focus.currentTarget;
                }}
              />
            )}
          </Field>

          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Names you can use</p>
            <p className="text-xs text-muted-foreground">
              Each name is replaced with the real value when the message is sent.
              {canManage &&
                ' Choose one to put it where the cursor is. Only these names work in this notification.'}
            </p>
            <ul className="flex flex-wrap gap-2">
              {event.variables.map((name) => (
                <li key={name}>
                  <button
                    type="button"
                    // Keeps the cursor in the field while the chip is pressed.
                    onMouseDown={(press) => press.preventDefault()}
                    onClick={() => insert(name)}
                    aria-label={`Insert the name ${name}`}
                    className="rounded-full border border-border bg-muted px-2.5 py-1 font-mono text-xs hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {`{{${name}}}`}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          {canManage && (
            <SubmitButton
              pending={isSubmitting && !previewing}
              disabled={!isDirty || isSubmitting || restore.isPending}
            >
              Save wording
            </SubmitButton>
          )}
          <Button
            variant="outline"
            disabled={isSubmitting || restore.isPending}
            onClick={() => void onPreview()}
          >
            {previewing ? <Spinner /> : <Eye aria-hidden="true" />}
            Preview
          </Button>
          {canManage && setting.customised && (
            <Button
              variant="ghost"
              className="sm:ml-auto"
              disabled={isSubmitting || restore.isPending}
              onClick={() => {
                restore.reset();
                setAskingReset(true);
              }}
            >
              Use built-in wording
            </Button>
          )}
          {canManage && isDirty && (
            <span className="basis-full text-sm text-muted-foreground">
              You have unsaved changes. They are lost if you choose another notification.
            </span>
          )}
        </div>
      </form>

      <PreviewDialog preview={preview} channel={channel} onClose={() => setPreview(null)} />
      <ConfirmDialog
        open={askingReset}
        destructive
        title="Go back to the built-in wording?"
        description={`Your own wording of “${event.label}” (${CHANNEL_LABELS[channel].toLowerCase()}) is removed and cannot be brought back. Messages already sent are not changed.`}
        confirmLabel="Use built-in wording"
        pending={restore.isPending}
        error={restore.isError ? errorMessage(restore.error) : undefined}
        onCancel={() => {
          setAskingReset(false);
          restore.reset();
        }}
        onConfirm={() => restore.mutate()}
      />
    </>
  );
}

/** What each notification says: one notification and one channel at a time. */
export function WordingTab({
  settings,
  canManage,
}: {
  settings: NotificationSettings;
  canManage: boolean;
}) {
  const { params, show } = useUrlView();

  const event =
    settings.events.find((item) => item.key === params.get('event')) ?? settings.events[0];
  if (!event) {
    return (
      <Card>
        <EmptyState icon={<BellOff />} title="There are no notifications to word" />
      </Card>
    );
  }

  const channels = CHANNEL_ORDER.filter((value) =>
    event.channels.some((item) => item.channel === value),
  );
  const channel = parseChoice(params.get('channel'), channels) ?? channels[0];
  const setting = event.channels.find((item) => item.channel === channel);
  const choose = (eventKey: string, nextChannel: NotificationChannel | undefined) =>
    show({ tab: 'wording', event: eventKey, channel: nextChannel });

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Choose a notification</CardTitle>
          <CardDescription>
            Every notification has built-in wording. Write your own where you want it to sound like
            your business.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-x-6 gap-y-4">
          <Field label="Notification" className="w-full sm:w-80">
            {(props) => (
              <Select
                {...props}
                value={event.key}
                // The channel starts over: not every notification has the same ones.
                onChange={(change) => choose(change.target.value, undefined)}
              >
                {AUDIENCES.map((audience) => {
                  const events = settings.events.filter((item) => item.audience === audience);
                  if (events.length === 0) return null;
                  return (
                    <optgroup key={audience} label={AUDIENCE_LABELS[audience]}>
                      {events.map((item) => (
                        <option key={item.key} value={item.key}>
                          {item.label}
                          {item.channels.some((value) => value.customised) ? ' (your wording)' : ''}
                        </option>
                      ))}
                    </optgroup>
                  );
                })}
              </Select>
            )}
          </Field>
          {channel && (
            <RadioGroup
              legend="Sent as"
              showLegend
              layout="segmented"
              options={channels.map((value) => ({ value, label: CHANNEL_LABELS[value] }))}
              value={channel}
              onChange={(value) => choose(event.key, value)}
            />
          )}
        </CardContent>
      </Card>

      {setting && channel && (
        <Card>
          <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <CardTitle>
                {event.label}: {CHANNEL_LABELS[channel].toLowerCase()}
              </CardTitle>
              <CardDescription>{event.description}</CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              {setting.customised ? (
                <Badge variant="info">Your own wording</Badge>
              ) : (
                <Badge>Built-in wording</Badge>
              )}
              {!setting.enabled && <Badge variant="warning">Switched off</Badge>}
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {channel === 'SMS' && !settings.smsAvailable && (
              <Alert variant="warning">
                Text messages are not set up on this installation, so this wording is not sent to
                anyone yet.
              </Alert>
            )}
            {/* A new form for each notification and channel, so no wording carries over. */}
            <WordingForm
              key={`${event.key}|${channel}`}
              event={event}
              setting={setting}
              canManage={canManage}
            />
          </CardContent>
        </Card>
      )}
    </>
  );
}
