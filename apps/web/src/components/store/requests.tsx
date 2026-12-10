'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  CUSTOMER_REQUEST_STATUS_LABELS,
  CUSTOMER_REQUEST_TYPE_LABELS,
  type CustomerRequestStatus,
  type CustomerRequestType,
  type PortalRequest,
} from '@rentflow/types';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  Field,
  Input,
  Textarea,
  useToast,
  type BadgeProps,
} from '@rentflow/ui';
import { portalRequestSchema } from '@rentflow/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { formatPeriod } from '@/components/bookings/labels';
import { zonedInputToIso } from '@/components/rentals/time';
import { SubmitButton } from '@/components/submit-button';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { errorMessage, reportFormError } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { portalKeys } from '@/lib/store-keys';
import { useStore } from './store-context';

const STATUS_VARIANTS: Record<CustomerRequestStatus, NonNullable<BadgeProps['variant']>> = {
  OPEN: 'warning',
  RESOLVED: 'success',
  DECLINED: 'danger',
  WITHDRAWN: 'neutral',
};

export function RequestStatusBadge({ status }: { status: CustomerRequestStatus }) {
  return <Badge variant={STATUS_VARIANTS[status]}>{CUSTOMER_REQUEST_STATUS_LABELS[status]}</Badge>;
}

/** Refreshes everything of the customer's that a request or booking change can touch. */
export function usePortalChanged(): () => Promise<void> {
  const { slug } = useStore();
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: portalKeys.all(slug) });
}

interface RequestCopy {
  title: string;
  description: string;
  messageLabel: string;
  submit: string;
}

const COPY: Record<CustomerRequestType, RequestCopy> = {
  CANCELLATION: {
    title: 'Ask to cancel this booking',
    description:
      'This sends a request to the business. The booking stays as it is until they answer, and their cancellation policy decides any refund.',
    messageLabel: 'Why do you want to cancel?',
    submit: 'Send request',
  },
  RESCHEDULE: {
    title: 'Ask to change the dates',
    description:
      'This sends a request to the business. The booking keeps its current dates until they answer; the price may change with the new dates.',
    messageLabel: 'Anything the business should know',
    submit: 'Send request',
  },
  EXTENSION: {
    title: 'Ask for more time',
    description:
      'This sends a request to the business. The return time stays as it is until they answer; extra time is usually charged.',
    messageLabel: 'Anything the business should know',
    submit: 'Send request',
  },
  SUPPORT: {
    title: 'Ask a question',
    description: 'Your question goes to the business. Their answer shows on your requests page.',
    messageLabel: 'Your question',
    submit: 'Send question',
  },
};

interface RequestTarget {
  id: string;
  reference: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
}

function RequestForm({
  type,
  booking,
  timezone,
  onDone,
}: {
  type: CustomerRequestType;
  booking: RequestTarget | null;
  timezone: string;
  onDone: () => void;
}) {
  const { slug, info } = useStore();
  const { toast } = useToast();
  const changed = usePortalChanged();
  const copy = COPY[type];
  // Times are typed as a clock at the branch shows them, and sent as instants.
  const asInstant = (value: unknown) =>
    typeof value === 'string' && value ? (zonedInputToIso(value, timezone) ?? value) : null;

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(portalRequestSchema),
    defaultValues: {
      type,
      bookingId: booking?.id ?? null,
      message: '',
      requestedStartsAt: null,
      requestedEndsAt: null,
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await api.portal(slug).requests.create(values);
      toast({
        variant: 'success',
        title: type === 'SUPPORT' ? 'Question sent' : 'Request sent',
        description: `${info.name} will answer it. Nothing has changed yet.`,
      });
      onDone();
      await changed();
    } catch (error) {
      reportFormError(error, setError, {
        fields: ['message', 'requestedStartsAt', 'requestedEndsAt'],
      });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      {errors.bookingId?.message && <Alert variant="danger">{errors.bookingId.message}</Alert>}
      {booking && type !== 'SUPPORT' && (
        <p className="text-sm text-muted-foreground">
          Booking {booking.reference}, now{' '}
          {formatPeriod(booking.startsAt, booking.endsAt, booking.timezone)} ({timezone} time).
        </p>
      )}
      {type === 'RESCHEDULE' && (
        <Field label="New start" error={errors.requestedStartsAt?.message}>
          {(control) => (
            <Input
              type="datetime-local"
              {...control}
              {...register('requestedStartsAt', { setValueAs: asInstant })}
            />
          )}
        </Field>
      )}
      {(type === 'RESCHEDULE' || type === 'EXTENSION') && (
        <Field
          label={type === 'EXTENSION' ? 'New return time' : 'New end'}
          error={errors.requestedEndsAt?.message}
        >
          {(control) => (
            <Input
              type="datetime-local"
              {...control}
              {...register('requestedEndsAt', { setValueAs: asInstant })}
            />
          )}
        </Field>
      )}
      <Field label={copy.messageLabel} error={errors.message?.message}>
        {(control) => <Textarea rows={4} maxLength={2000} {...control} {...register('message')} />}
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={onDone} disabled={isSubmitting}>
          Not now
        </Button>
        <SubmitButton pending={isSubmitting}>{copy.submit}</SubmitButton>
      </div>
    </form>
  );
}

/**
 * A request to the business: to cancel, to move, to extend, or a question.
 * It only records the request for staff; nothing about the booking changes here.
 */
export function RequestDialog({
  type,
  booking,
  onClose,
}: {
  /** Null keeps the dialog closed. */
  type: CustomerRequestType | null;
  booking: RequestTarget | null;
  onClose: () => void;
}) {
  const { info } = useStore();
  return (
    <Dialog
      open={type !== null}
      onClose={onClose}
      title={type ? COPY[type].title : ''}
      description={type ? COPY[type].description : undefined}
    >
      {type && (
        <RequestForm
          type={type}
          booking={booking}
          timezone={booking?.timezone ?? info.timezone}
          onDone={onClose}
        />
      )}
    </Dialog>
  );
}

/** Requests with their status and the business's answer. Open ones can be withdrawn. */
export function RequestList({
  requests,
  timezone,
  showBooking = true,
}: {
  requests: readonly PortalRequest[];
  timezone: string;
  /** Leave the booking's reference out, on the booking's own page. */
  showBooking?: boolean;
}) {
  const { slug, href } = useStore();
  const { toast } = useToast();
  const changed = usePortalChanged();
  const [target, setTarget] = useState<PortalRequest | null>(null);

  const withdraw = useMutation({
    mutationFn: (request: PortalRequest) => api.portal(slug).requests.withdraw(request.id),
    onSuccess: async () => {
      toast({ variant: 'success', title: 'Request withdrawn' });
      setTarget(null);
      await changed();
    },
  });

  function close() {
    setTarget(null);
    withdraw.reset();
  }

  return (
    <>
      <ul className="flex flex-col divide-y divide-border">
        {requests.map((request) => (
          <li key={request.id} className="flex flex-col gap-2 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">{CUSTOMER_REQUEST_TYPE_LABELS[request.type]}</span>
              <RequestStatusBadge status={request.status} />
            </div>
            <p className="text-xs text-muted-foreground">
              Sent {formatDateTime(request.createdAt, timezone)}
              {showBooking && request.booking && (
                <>
                  {' · about booking '}
                  <TextLink href={href(`/account/bookings/${request.booking.id}`)}>
                    {request.booking.reference}
                  </TextLink>
                </>
              )}
            </p>
            {request.requestedEndsAt && (
              <p className="text-sm">
                <span className="text-muted-foreground">Asked for: </span>
                {request.requestedStartsAt
                  ? formatPeriod(request.requestedStartsAt, request.requestedEndsAt, timezone)
                  : `until ${formatDateTime(request.requestedEndsAt, timezone)}`}
              </p>
            )}
            <p className="whitespace-pre-line break-words text-sm">{request.message}</p>
            {request.response && (
              <div className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
                <p className="text-xs font-medium text-muted-foreground">
                  Answer from the business
                  {request.handledAt ? ` · ${formatDateTime(request.handledAt, timezone)}` : ''}
                </p>
                <p className="mt-1 whitespace-pre-line break-words">{request.response}</p>
              </div>
            )}
            {request.status === 'OPEN' && (
              <div>
                <Button variant="outline" size="sm" onClick={() => setTarget(request)}>
                  Withdraw
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={target !== null}
        title="Withdraw this request?"
        description="The business will no longer act on it. You can send a new one at any time."
        confirmLabel="Withdraw"
        cancelLabel="Keep it"
        pending={withdraw.isPending}
        error={withdraw.isError ? errorMessage(withdraw.error) : undefined}
        onCancel={close}
        onConfirm={() => {
          if (target) withdraw.mutate(target);
        }}
      />
    </>
  );
}
