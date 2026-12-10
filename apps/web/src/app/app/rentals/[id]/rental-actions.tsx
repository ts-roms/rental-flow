'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  BookingErrorCodes,
  RENTAL_CHARGE_TYPE_LABELS,
  type RentalChargeInfo,
  type RentalDetail,
} from '@rentflow/types';
import { Alert, Dialog, Field, Input, Select, Textarea } from '@rentflow/ui';
import {
  chargeWaiveSchema,
  rentalChargeSchema,
  rentalExtendSchema,
  type ChargeWaiveInput,
  type RentalChargeInput,
  type RentalExtendBody,
} from '@rentflow/validation';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { viewerTimezone } from '@/components/bookings/time';
import { FormFooter } from '@/components/inventory/form-footer';
import { apiFieldErrors, issueErrors, type FieldErrors } from '@/components/pricing/form-issues';
import { toZonedInputValue, zonedInputToIso } from '@/components/rentals/time';
import { useRentalSaved } from '@/components/rentals/use-rental-saved';
import { api } from '@/lib/api';
import { errorMessage, hasErrorCode, reportFormError } from '@/lib/errors';
import { formatDateTime, formatMoney } from '@/lib/format';

const CHARGE_TYPES = ['SERVICE', 'DAMAGE', 'MISSING_ITEM'] as const;

function ExtendForm({ rental, onDone }: { rental: RentalDetail; onDone: () => void }) {
  const saved = useRentalSaved();
  const tz = rental.timezone;
  const [due, setDue] = useState(() => toZonedInputValue(rental.dueAt, tz));
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const extend = useMutation({
    mutationFn: (body: RentalExtendBody) => api.rentals.extend(rental.id, body),
    onSuccess: (result) => {
      saved('Rental extended', result);
      onDone();
    },
    onError: (error) => setErrors(apiFieldErrors(error)),
  });
  const notAvailable = hasErrorCode(extend.error, BookingErrorCodes.NOT_AVAILABLE);
  const newDueAt = zonedInputToIso(due, tz);

  function submit(event: FormEvent) {
    event.preventDefault();
    extend.reset();
    if (!newDueAt) {
      setErrors({ newDueAt: 'Enter the new time it is due back' });
      return;
    }
    if (new Date(newDueAt) <= new Date(rental.dueAt)) {
      setErrors({ newDueAt: 'Choose a time after the time it is due now' });
      return;
    }
    const parsed = rentalExtendSchema.safeParse({ newDueAt, reason });
    if (!parsed.success) {
      setErrors(issueErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    extend.mutate(parsed.data);
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {extend.isError && !errors.newDueAt && !errors.reason && (
        <Alert
          variant="danger"
          title={notAvailable ? 'Not free for the longer period' : 'The rental was not extended'}
        >
          {errorMessage(extend.error)}
        </Alert>
      )}
      <Field
        label="New time due back"
        hint={
          tz === viewerTimezone()
            ? `Due now: ${formatDateTime(rental.dueAt, tz)}.`
            : `In ${tz} time, the time at the branch. Due now: ${formatDateTime(rental.dueAt, tz)}.`
        }
        error={errors.newDueAt}
      >
        {(props) => (
          <Input
            type="datetime-local"
            min={toZonedInputValue(rental.dueAt, tz)}
            {...props}
            value={due}
            onChange={(event) => {
              setDue(event.target.value);
              setErrors({});
              extend.reset();
            }}
          />
        )}
      </Field>
      <Field label="Reason (optional)" hint="Kept in the rental’s history." error={errors.reason}>
        {(props) => (
          <Textarea
            rows={2}
            maxLength={300}
            {...props}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </Field>
      <p className="text-xs text-muted-foreground">
        What the extra time costs is added to the rental as an extension charge. The units must be
        free for the longer period.
      </p>
      <FormFooter pending={extend.isPending} onCancel={onDone}>
        Extend rental
      </FormFooter>
    </form>
  );
}

/** Moves the time a rental is due back to a later one. */
export function ExtendDialog({
  rental,
  open,
  onClose,
}: {
  rental: RentalDetail;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Extend ${rental.booking.reference}`}
      description="Let the customer keep the units for longer."
    >
      {open && <ExtendForm rental={rental} onDone={onClose} />}
    </Dialog>
  );
}

function ChargeForm({ rental, onDone }: { rental: RentalDetail; onDone: () => void }) {
  const saved = useRentalSaved();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof rentalChargeSchema>, unknown, RentalChargeInput>({
    resolver: zodResolver(rentalChargeSchema),
    defaultValues: { type: 'SERVICE', description: '', amount: '' },
  });
  const onSubmit = handleSubmit(async (values) => {
    try {
      saved('Charge added', await api.rentals.addCharge(rental.id, values));
      onDone();
    } catch (error) {
      reportFormError(error, setError, { fields: ['type', 'description', 'amount'] });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <Field label="What it is for" error={errors.type?.message}>
        {(props) => (
          <Select {...props} {...register('type')}>
            {CHARGE_TYPES.map((type) => (
              <option key={type} value={type}>
                {RENTAL_CHARGE_TYPE_LABELS[type]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Description" error={errors.description?.message}>
        {(props) => (
          <Input maxLength={200} autoComplete="off" {...props} {...register('description')} />
        )}
      </Field>
      <Field
        label={`Amount (${rental.currency})`}
        hint="Such as 1500 or 1500.50."
        error={errors.amount?.message}
      >
        {(props) => (
          <Input
            inputMode="decimal"
            maxLength={12}
            autoComplete="off"
            {...props}
            {...register('amount')}
          />
        )}
      </Field>
      <FormFooter pending={isSubmitting} onCancel={onDone}>
        Add charge
      </FormFooter>
    </form>
  );
}

/** Adds a charge for a service, damage, or a missing item to a rental. */
export function ChargeDialog({
  rental,
  open,
  onClose,
}: {
  rental: RentalDetail;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add a charge"
      description={`${rental.booking.reference}: the charge is added to what the customer owes for this rental.`}
    >
      {open && <ChargeForm rental={rental} onDone={onClose} />}
    </Dialog>
  );
}

function WaiveForm({
  rental,
  charge,
  onDone,
}: {
  rental: RentalDetail;
  charge: RentalChargeInfo;
  onDone: () => void;
}) {
  const saved = useRentalSaved();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof chargeWaiveSchema>, unknown, ChargeWaiveInput>({
    resolver: zodResolver(chargeWaiveSchema),
    defaultValues: { reason: '' },
  });
  const onSubmit = handleSubmit(async (values) => {
    try {
      saved('Charge waived', await api.rentals.waiveCharge(rental.id, charge.id, values));
      onDone();
    } catch (error) {
      reportFormError(error, setError, { fields: ['reason'] });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <Field label="Reason" hint="Kept with the charge." error={errors.reason?.message}>
        {(props) => <Textarea rows={3} maxLength={300} {...props} {...register('reason')} />}
      </Field>
      <FormFooter pending={isSubmitting} onCancel={onDone} destructive>
        Waive charge
      </FormFooter>
    </form>
  );
}

/** Asks for a reason before a pending charge is waived. */
export function WaiveDialog({
  rental,
  charge,
  onClose,
}: {
  rental: RentalDetail;
  charge: RentalChargeInfo | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={charge !== null}
      onClose={onClose}
      title="Waive this charge?"
      description={
        charge
          ? `${RENTAL_CHARGE_TYPE_LABELS[charge.type]} of ${formatMoney(charge.amount, rental.currency)}: ${charge.description}. The customer will no longer owe it. This cannot be undone.`
          : undefined
      }
    >
      {charge && <WaiveForm rental={rental} charge={charge} onDone={onClose} />}
    </Dialog>
  );
}
