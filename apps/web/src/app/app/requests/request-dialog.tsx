'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  CUSTOMER_REQUEST_TYPE_LABELS,
  type CustomerRequestInfo,
  type CustomerRequestType,
} from '@rentflow/types';
import { Alert, Dialog, Field, RadioGroup, Textarea, cn, useToast } from '@rentflow/ui';
import { customerRequestAnswerSchema, type CustomerRequestAnswerInput } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useForm, type Resolver } from 'react-hook-form';
import { CalendarClock, Mail, Phone } from 'lucide-react';
import { initialsOf } from '@/components/avatar';
import { BookingStatusBadge } from '@/components/bookings/labels';
import { FormFooter } from '@/components/inventory/form-footer';
import {
  REQUEST_TYPE_ICONS,
  REQUEST_TYPE_TONES,
  RequestStatusBadge,
  requestedTimes,
} from '@/components/storefront-admin/request-labels';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { reportFormError } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

type Outcome = 'RESOLVED' | 'DECLINED';

interface AnswerValues {
  /** Empty until a choice is made, so nothing is recorded by accident. */
  outcome: Outcome | '';
  response: string;
}

/** What has to happen to the booking itself before "done" is a true answer. */
const BEFORE_ANSWERING: Record<CustomerRequestType, string> = {
  CANCELLATION:
    'To agree, cancel the booking on its own page first. Any refund is recorded there too.',
  RESCHEDULE: 'To agree, reschedule the booking on its own page first.',
  EXTENSION:
    'To agree, extend the rental first: open the booking, then its rental, and extend it there.',
  SUPPORT: 'If the answer involves a change to a booking, make that change first.',
};

function AnswerForm({ request, onDone }: { request: CustomerRequestInfo; onDone: () => void }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<AnswerValues, unknown, CustomerRequestAnswerInput>({
    // The form starts with no outcome chosen, which the schema then refuses.
    resolver: zodResolver(customerRequestAnswerSchema) as unknown as Resolver<
      AnswerValues,
      unknown,
      CustomerRequestAnswerInput
    >,
    defaultValues: { outcome: '', response: '' },
  });
  const outcome = watch('outcome');

  const onSubmit = handleSubmit(async (values) => {
    try {
      await api.customerRequests.answer(request.id, values);
      toast({
        title: values.outcome === 'RESOLVED' ? 'Request marked as done' : 'Request declined',
        description: `${request.customer.displayName} can see your answer on the public site.`,
      });
      onDone();
      await queryClient.invalidateQueries({ queryKey: queryKeys.customerRequests.all });
    } catch (error) {
      reportFormError(error, setError, { fields: ['outcome', 'response'] });
      // Someone else may have answered, or the customer withdrew it: show what is true now.
      void queryClient.invalidateQueries({ queryKey: queryKeys.customerRequests.all });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <div className="flex flex-col gap-1.5">
        <RadioGroup<Outcome | ''>
          legend="Your answer"
          showLegend
          disabled={isSubmitting}
          value={outcome}
          onChange={(value) =>
            setValue('outcome', value, { shouldDirty: true, shouldValidate: true })
          }
          options={[
            {
              value: 'RESOLVED',
              label: 'Done',
              description: 'You did what was asked, or answered the question.',
            },
            {
              value: 'DECLINED',
              label: 'Declined',
              description: 'You are not doing what was asked. Say why in the message.',
            },
          ]}
        />
        {errors.outcome && (
          <p role="alert" className="text-xs font-medium text-destructive">
            Choose Done or Declined.
          </p>
        )}
      </div>
      <Field
        label="Message to the customer"
        hint="The customer reads this on the public site. It is not sent by email from here."
        error={errors.response?.message}
      >
        {(props) => (
          <Textarea
            rows={4}
            maxLength={2000}
            disabled={isSubmitting}
            {...props}
            {...register('response')}
          />
        )}
      </Field>
      <FormFooter pending={isSubmitting} onCancel={onDone}>
        Record the answer
      </FormFooter>
    </form>
  );
}

/** A round badge with a person's initials. Decorative: their name is written beside it. */
function Initials({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  );
}

/** What the customer wrote and, once answered, what the business said, as a conversation. */
function Conversation({ request }: { request: CustomerRequestInfo }) {
  const tz = request.timezone;
  const name = request.customer.displayName;
  const answered = request.status === 'RESOLVED' || request.status === 'DECLINED';
  const handler = request.handledBy?.name ?? 'Someone no longer on the team';
  return (
    <ol aria-label="Conversation" className="flex flex-col gap-3">
      <li className="flex max-w-[90%] items-end gap-2.5">
        <Initials name={name} className="bg-muted text-foreground" />
        <div className="flex min-w-0 flex-col gap-1 rounded-2xl rounded-bl-sm bg-muted px-4 py-2.5">
          <p className="text-xs">
            <span className="font-semibold">{name}</span>
            <span className="text-muted-foreground">
              {' '}
              wrote · {formatDateTime(request.createdAt, tz)}
            </span>
          </p>
          <p className="whitespace-pre-wrap break-words text-sm">{request.message}</p>
        </div>
      </li>
      {answered && (
        <li className="ml-auto flex max-w-[90%] flex-row-reverse items-end gap-2.5">
          <Initials name={handler} className="bg-primary/10 text-primary" />
          <div
            className={cn(
              'flex min-w-0 flex-col gap-1 rounded-2xl rounded-br-sm border px-4 py-2.5',
              request.status === 'RESOLVED'
                ? 'border-success/30 bg-success/10'
                : 'border-destructive/25 bg-destructive/5',
            )}
          >
            <p className="text-xs">
              <span className="font-semibold">{handler}</span>
              <span className="text-muted-foreground">
                {' '}
                answered {request.status === 'RESOLVED' ? 'done' : 'declined'}
                {request.handledAt && ` · ${formatDateTime(request.handledAt, tz)}`}
              </span>
            </p>
            <p className="whitespace-pre-wrap break-words text-sm">
              {request.response || 'No message was written.'}
            </p>
          </div>
        </li>
      )}
      {request.status === 'WITHDRAWN' && (
        <li className="self-center rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground">
          The customer withdrew this request. There is nothing to answer.
        </li>
      )}
    </ol>
  );
}

/** One request in full, with the form to answer it while it still waits. */
export function RequestDialog({
  request,
  canAnswer,
  onClose,
}: {
  request: CustomerRequestInfo | null;
  canAnswer: boolean;
  onClose: () => void;
}) {
  const { can } = useAuth();
  const times = request ? requestedTimes(request) : null;
  const tz = request?.timezone;
  const Icon = request ? REQUEST_TYPE_ICONS[request.type] : null;

  return (
    <Dialog
      open={request !== null}
      onClose={onClose}
      size="lg"
      title={request ? `${CUSTOMER_REQUEST_TYPE_LABELS[request.type]} request` : 'Request'}
      description={
        request && `From ${request.customer.displayName}, ${formatDateTime(request.createdAt, tz)}`
      }
    >
      {request && Icon && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-4">
            <span
              aria-hidden="true"
              className={cn(
                'inline-flex size-10 shrink-0 items-center justify-center rounded-xl',
                REQUEST_TYPE_TONES[request.type],
              )}
            >
              <Icon className="size-5" />
            </span>
            <div className="flex min-w-48 flex-1 flex-col gap-1">
              <span className="font-semibold">
                {can('customers.read') ? (
                  <TextLink href={`/app/customers/${request.customer.id}`}>
                    {request.customer.displayName}
                  </TextLink>
                ) : (
                  request.customer.displayName
                )}
              </span>
              <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {request.customer.email && (
                  <a
                    href={`mailto:${request.customer.email}`}
                    className="inline-flex min-w-0 items-center gap-1.5 break-all hover:text-foreground"
                  >
                    <Mail aria-hidden="true" className="size-3.5 shrink-0" />
                    {request.customer.email}
                  </a>
                )}
                {request.customer.phone && (
                  <a
                    href={`tel:${request.customer.phone}`}
                    className="inline-flex items-center gap-1.5 hover:text-foreground"
                  >
                    <Phone aria-hidden="true" className="size-3.5" />
                    {request.customer.phone}
                  </a>
                )}
              </span>
            </div>
            <span className="flex items-center gap-2 text-sm">
              <span className="sr-only">Status:</span>
              <RequestStatusBadge status={request.status} />
            </span>
          </div>

          <div className={cn('grid gap-3', times && 'sm:grid-cols-2')}>
            <div className="flex flex-col gap-1.5 rounded-xl border border-border p-3">
              <span className="text-xs font-medium text-muted-foreground">Booking</span>
              {request.booking ? (
                <span className="flex flex-wrap items-center gap-2 text-sm">
                  <TextLink href={`/app/bookings/${request.booking.id}`} className="font-mono">
                    {request.booking.reference}
                  </TextLink>
                  {request.bookingStatus && (
                    <>
                      <span className="sr-only">is</span>
                      <BookingStatusBadge status={request.bookingStatus} />
                      <span className="sr-only">now</span>
                    </>
                  )}
                </span>
              ) : (
                <span className="text-sm">Not about a booking</span>
              )}
            </div>
            {times && (
              <div className="flex flex-col gap-1.5 rounded-xl border border-primary/30 bg-primary/5 p-3">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary">
                  <CalendarClock aria-hidden="true" className="size-3.5" />
                  New time asked for
                </span>
                <span className="text-sm font-medium">{times}</span>
                {tz && <span className="text-xs text-muted-foreground">In {tz} time.</span>}
              </div>
            )}
          </div>

          <Conversation request={request} />

          {request.status === 'OPEN' && (
            <>
              <Alert variant="warning" title="Answering does not change the booking">
                <p>
                  It only records your answer and shows it to the customer.{' '}
                  {BEFORE_ANSWERING[request.type]}
                </p>
                {request.booking && (
                  <p className="mt-1">
                    <TextLink href={`/app/bookings/${request.booking.id}`}>
                      Open booking {request.booking.reference}
                    </TextLink>
                  </p>
                )}
              </Alert>
              {canAnswer ? (
                // A new form for each request, so one answer never carries over to the next.
                <AnswerForm key={request.id} request={request} onDone={onClose} />
              ) : (
                <Alert variant="info">
                  Your role can read requests but not answer them. Someone who manages bookings can.
                </Alert>
              )}
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}
