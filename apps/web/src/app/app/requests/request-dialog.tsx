'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  BOOKING_STATUS_LABELS,
  CUSTOMER_REQUEST_TYPE_LABELS,
  type CustomerRequestInfo,
  type CustomerRequestType,
} from '@rentflow/types';
import { Alert, Dialog, Field, RadioGroup, Textarea, useToast } from '@rentflow/ui';
import { customerRequestAnswerSchema, type CustomerRequestAnswerInput } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useForm, type Resolver } from 'react-hook-form';
import { Detail, DetailList } from '@/components/detail-list';
import { FormFooter } from '@/components/inventory/form-footer';
import { RequestStatusBadge, requestedTimes } from '@/components/storefront-admin/request-labels';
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
      {request && (
        <div className="flex flex-col gap-5">
          <DetailList>
            <Detail label="Status">
              <RequestStatusBadge status={request.status} />
            </Detail>
            <Detail label="Customer">
              {can('customers.read') ? (
                <TextLink href={`/app/customers/${request.customer.id}`}>
                  {request.customer.displayName}
                </TextLink>
              ) : (
                request.customer.displayName
              )}
            </Detail>
            <Detail label="Email">{request.customer.email ?? '—'}</Detail>
            <Detail label="Phone">{request.customer.phone || '—'}</Detail>
            <Detail label="Booking">
              {request.booking ? (
                <>
                  <TextLink href={`/app/bookings/${request.booking.id}`}>
                    {request.booking.reference}
                  </TextLink>
                  {request.bookingStatus &&
                    ` · ${BOOKING_STATUS_LABELS[request.bookingStatus]} now`}
                </>
              ) : (
                'Not about a booking'
              )}
            </Detail>
            {times && <Detail label="New time asked for">{times}</Detail>}
          </DetailList>
          {times && tz && (
            <p className="-mt-3 text-xs text-muted-foreground">Times are shown in {tz} time.</p>
          )}

          <div className="flex flex-col gap-1.5">
            <h3 className="text-sm font-semibold">What the customer wrote</h3>
            <p className="whitespace-pre-wrap break-words rounded-md border border-border bg-muted px-3 py-2 text-sm">
              {request.message}
            </p>
          </div>

          {request.status === 'OPEN' ? (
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
          ) : request.status === 'WITHDRAWN' ? (
            <Alert variant="info">
              The customer withdrew this request. There is nothing to answer.
            </Alert>
          ) : (
            <div className="flex flex-col gap-1.5">
              <h3 className="text-sm font-semibold">
                {request.status === 'RESOLVED' ? 'Answered: done' : 'Answered: declined'}
              </h3>
              <p className="whitespace-pre-wrap break-words rounded-md border border-border px-3 py-2 text-sm">
                {request.response || 'No message was written.'}
              </p>
              <p className="text-xs text-muted-foreground">
                {request.handledBy?.name ?? 'Someone no longer on the team'}
                {request.handledAt && ` · ${formatDateTime(request.handledAt, tz)}`}
              </p>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
