'use client';

import { ApiError } from '@rentflow/sdk';
import { BookingErrorCodes, type BookingDetail, type BookingItemInfo } from '@rentflow/types';
import { Alert, Checkbox, Dialog, Field, Input, Textarea, useToast } from '@rentflow/ui';
import {
  bookingRescheduleSchema,
  type BookingDecisionBody,
  type BookingRescheduleBody,
} from '@rentflow/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { AvailabilityNote, useAvailability } from '@/components/bookings/availability';
import { formatPeriod } from '@/components/bookings/labels';
import { viewerTimezone } from '@/components/bookings/time';
import { FormFooter } from '@/components/inventory/form-footer';
import { apiFieldErrors, issueErrors, type FieldErrors } from '@/components/pricing/form-issues';
import { api } from '@/lib/api';
import { errorMessage, hasErrorCode } from '@/lib/errors';
import { localInputToIso, toLocalInputValue } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

/** Stores a booking the API sent back after a change and refreshes everything that shows it. */
export function useBookingSaved() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  return (title: string, saved: BookingDetail) => {
    toast({ title, description: saved.reference });
    queryClient.setQueryData(queryKeys.bookings.detail(saved.id), saved);
    void queryClient.invalidateQueries({ queryKey: queryKeys.bookings.all });
  };
}

export type Decision = 'reject' | 'cancel' | 'no_show';

const DECISIONS: Record<
  Decision,
  {
    title: string;
    description: string;
    reason: 'required' | 'optional' | 'none';
    confirmLabel: string;
    done: string;
    run: (id: string, body: BookingDecisionBody) => Promise<BookingDetail>;
  }
> = {
  reject: {
    title: 'Reject this booking?',
    description: 'The booking is closed as rejected and the units it holds are freed.',
    reason: 'required',
    confirmLabel: 'Reject booking',
    done: 'Booking rejected',
    run: (id, body) => api.bookings.reject(id, body),
  },
  cancel: {
    title: 'Cancel this booking?',
    description:
      'The booking is closed as cancelled and the units it holds are freed. This cannot be undone.',
    reason: 'optional',
    confirmLabel: 'Cancel booking',
    done: 'Booking cancelled',
    run: (id, body) => api.bookings.cancel(id, body),
  },
  no_show: {
    title: 'Mark as a no-show?',
    description:
      'Records that the customer did not come. The booking is closed and its units are freed. This cannot be undone.',
    reason: 'none',
    confirmLabel: 'Mark as no-show',
    done: 'Marked as a no-show',
    run: (id, body) => api.bookings.noShow(id, body),
  },
};

function DecisionForm({
  booking,
  decision,
  onDone,
}: {
  booking: BookingDetail;
  decision: Decision;
  onDone: () => void;
}) {
  const config = DECISIONS[decision];
  const saved = useBookingSaved();
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string>();
  const run = useMutation({
    mutationFn: (body: BookingDecisionBody) => config.run(booking.id, body),
    onSuccess: (result) => {
      saved(config.done, result);
      onDone();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const text = reason.trim();
    if (config.reason === 'required' && text.length === 0) {
      setReasonError('Say why, so there is a record of it');
      return;
    }
    run.mutate({ reason: text });
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {run.isError && <Alert variant="danger">{errorMessage(run.error)}</Alert>}
      {config.reason !== 'none' && (
        <Field
          label={config.reason === 'required' ? 'Reason' : 'Reason (optional)'}
          hint="Kept in the booking’s history."
          error={reasonError ?? apiFieldErrors(run.error).reason}
        >
          {(props) => (
            <Textarea
              rows={3}
              maxLength={500}
              {...props}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setReasonError(undefined);
              }}
            />
          )}
        </Field>
      )}
      <FormFooter pending={run.isPending} onCancel={onDone} destructive>
        {config.confirmLabel}
      </FormFooter>
    </form>
  );
}

/** Asks before a booking is rejected, cancelled, or marked as a no-show. */
export function DecisionDialog({
  booking,
  decision,
  onClose,
}: {
  booking: BookingDetail;
  decision: Decision | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={decision !== null}
      onClose={onClose}
      title={decision ? DECISIONS[decision].title : ''}
      description={
        decision ? `${booking.reference}: ${DECISIONS[decision].description}` : undefined
      }
    >
      {decision && <DecisionForm booking={booking} decision={decision} onDone={onClose} />}
    </Dialog>
  );
}

function ItemAvailability({
  booking,
  item,
  period,
}: {
  booking: BookingDetail;
  item: BookingItemInfo;
  period: { startsAt: string; endsAt: string } | null;
}) {
  const availability = useAvailability(
    period
      ? {
          productId: item.product.id,
          ...(item.variant ? { variantId: item.variant.id } : {}),
          branchId: booking.branch.id,
          ...period,
          quantity: item.quantity,
          excludeBookingId: booking.id,
        }
      : null,
  );
  return (
    <li className="flex flex-col gap-0.5">
      <span className="text-sm font-medium">
        {item.quantity > 1 && `${item.quantity.toLocaleString()} × `}
        {item.product.name}
        {item.variant && ` (${item.variant.name})`}
      </span>
      {period ? (
        <AvailabilityNote state={availability} />
      ) : (
        <span className="text-sm text-muted-foreground">Enter the new period to check.</span>
      )}
    </li>
  );
}

function RescheduleForm({ booking, onDone }: { booking: BookingDetail; onDone: () => void }) {
  const baseId = useId();
  const saved = useBookingSaved();
  const [start, setStart] = useState(() => toLocalInputValue(new Date(booking.startsAt)));
  const [end, setEnd] = useState(() => toLocalInputValue(new Date(booking.endsAt)));
  const [reason, setReason] = useState('');
  const [overrideRules, setOverrideRules] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const move = useMutation({
    mutationFn: (body: BookingRescheduleBody) => api.bookings.reschedule(booking.id, body),
    onSuccess: (result) => {
      saved('Booking moved', result);
      onDone();
    },
    onError: (error) => setErrors(apiFieldErrors(error)),
  });

  const from = new Date(start);
  const to = new Date(end);
  const period =
    !Number.isNaN(from.getTime()) && !Number.isNaN(to.getTime()) && to > from
      ? { startsAt: from.toISOString(), endsAt: to.toISOString() }
      : null;
  const rulesBroken = hasErrorCode(move.error, BookingErrorCodes.RULES_BROKEN);
  const details = move.error instanceof ApiError ? move.error.details : [];
  // Field messages are shown on their fields; anything else belongs in the alert.
  const shownOnFields =
    details.length > 0 &&
    details.every(
      (detail) =>
        detail.path === 'startsAt' || detail.path === 'endsAt' || detail.path === 'reason',
    );

  function edited() {
    setErrors({});
    move.reset();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const found: Record<string, string> = {};
    if (!start) found.startsAt = 'Enter the new start';
    if (!end) found.endsAt = 'Enter the new end';
    if (Object.keys(found).length > 0) {
      setErrors(found);
      return;
    }
    const parsed = bookingRescheduleSchema.safeParse({
      startsAt: localInputToIso(start),
      endsAt: localInputToIso(end),
      overrideRules,
      reason,
    });
    if (!parsed.success) {
      setErrors(issueErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    move.mutate(parsed.data);
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {move.isError && !shownOnFields && (
        <Alert
          variant="danger"
          title={
            rulesBroken
              ? 'The new period breaks the rental rules'
              : hasErrorCode(move.error, BookingErrorCodes.NOT_AVAILABLE)
                ? 'Not available for the new period'
                : 'The booking was not moved'
          }
        >
          {rulesBroken && details.length > 0 ? (
            <>
              <ul className="list-disc pl-5">
                {details.map((detail) => (
                  <li key={detail.message}>{detail.message}</li>
                ))}
              </ul>
              <p className="mt-2">To move it anyway, tick “Move outside the rental rules” below.</p>
            </>
          ) : (
            errorMessage(move.error)
          )}
        </Alert>
      )}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label="New start" hint="In your own local time." error={errors.startsAt}>
          {(props) => (
            <Input
              type="datetime-local"
              {...props}
              value={start}
              onChange={(event) => {
                setStart(event.target.value);
                edited();
              }}
            />
          )}
        </Field>
        <Field label="New end" error={errors.endsAt}>
          {(props) => (
            <Input
              type="datetime-local"
              {...props}
              value={end}
              onChange={(event) => {
                setEnd(event.target.value);
                edited();
              }}
            />
          )}
        </Field>
      </div>
      {period && booking.timezone !== viewerTimezone() && (
        <p className="text-xs text-muted-foreground">
          At the branch ({booking.timezone} time):{' '}
          {formatPeriod(period.startsAt, period.endsAt, booking.timezone)}.
        </p>
      )}

      <div className="flex flex-col gap-2 rounded-md border border-border p-3" aria-live="polite">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Free for the new period
        </p>
        <ul className="flex flex-col gap-2">
          {booking.items.map((item) => (
            <ItemAvailability key={item.id} booking={booking} item={item} period={period} />
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          The units this booking already holds are counted as free.
        </p>
      </div>

      <Field label="Reason (optional)" hint="Kept in the booking’s history." error={errors.reason}>
        {(props) => (
          <Textarea
            rows={2}
            maxLength={500}
            {...props}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </Field>
      <div className="flex items-start gap-3">
        <Checkbox
          id={`${baseId}-override`}
          className="mt-0.5"
          checked={overrideRules}
          onChange={(event) => {
            setOverrideRules(event.target.checked);
            edited();
          }}
        />
        <label htmlFor={`${baseId}-override`} className="text-sm">
          <span className="font-medium">Move outside the rental rules</span>
          <span className="block text-muted-foreground">
            Allows a period the rental rules would refuse. Units must still be free.
          </span>
        </label>
      </div>
      <FormFooter pending={move.isPending} onCancel={onDone}>
        Move booking
      </FormFooter>
    </form>
  );
}

/** Moves a booking to another period. It is priced and its units are set aside again. */
export function RescheduleDialog({
  booking,
  open,
  onClose,
}: {
  booking: BookingDetail;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={`Reschedule ${booking.reference}`}
      description="The booking is priced again for the new period, and the same units are kept when they are free."
    >
      {open && <RescheduleForm booking={booking} onDone={onClose} />}
    </Dialog>
  );
}
