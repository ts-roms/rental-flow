'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { WEEKDAYS, type BusinessProfile, type Weekday } from '@rentflow/types';
import {
  Alert,
  Card,
  CardContent,
  Checkbox,
  Field,
  Input,
  Select,
  Textarea,
  useToast,
} from '@rentflow/ui';
import { updateBusinessProfileSchema, type UpdateBusinessProfileInput } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useMemo } from 'react';
import { useController, useForm, type Control, type Path } from 'react-hook-form';
import type { z } from 'zod';
import { SubmitButton } from '@/components/submit-button';
import { SECTIONS, SectionHeader } from './sections';
import { api } from '@/lib/api';
import { reportFormError } from '@/lib/errors';
import { supportedTimezones } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

type FormValues = z.input<typeof updateBusinessProfileSchema>;

const DAY_LABELS: Record<Weekday, string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
};

/** Hours a day starts with when it is switched from closed to open. */
const DEFAULT_HOURS = { open: '09:00', close: '17:00' };

/** Every field the API may name in a validation error. */
const SERVER_FIELDS: readonly Path<FormValues>[] = [
  'name',
  'currency',
  'timezone',
  'legalName',
  'contactEmail',
  'contactPhone',
  'addressLine',
  'city',
  'province',
  'postalCode',
  'country',
  'taxRegistrationNo',
  'taxRate',
  'taxInclusive',
  'bookingPolicy',
  'rentalPolicy',
  'cancellationPolicy',
  'handoverPayment',
  ...WEEKDAYS.flatMap((day): Path<FormValues>[] => [
    `businessHours.${day}`,
    `businessHours.${day}.open`,
    `businessHours.${day}.close`,
  ]),
];

function toFormValues(profile: BusinessProfile): FormValues {
  // The slug is shown but not editable, so it stays out of the form.
  const { slug: _slug, ...values } = profile;
  return values;
}

function DayHoursRow({
  day,
  control,
  disabled,
}: {
  day: Weekday;
  control: Control<FormValues, unknown, UpdateBusinessProfileInput>;
  disabled: boolean;
}) {
  const id = useId();
  const { field, fieldState } = useController({ control, name: `businessHours.${day}` });
  const hours = field.value;
  // Errors arrive either for the whole day or for one of its two times.
  const nested = fieldState.error as
    { message?: string; open?: { message?: string }; close?: { message?: string } } | undefined;
  const error = nested?.open?.message ?? nested?.close?.message ?? nested?.message;
  const label = DAY_LABELS[day];

  return (
    <div role="group" aria-labelledby={`${id}-day`} className="flex flex-col gap-1.5 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span id={`${id}-day`} className="w-24 text-sm font-medium">
          {label}
        </span>
        <span className="flex w-20 items-center gap-2">
          <Checkbox
            id={`${id}-open`}
            checked={hours !== null}
            disabled={disabled}
            onBlur={field.onBlur}
            onChange={(event) => field.onChange(event.target.checked ? DEFAULT_HOURS : null)}
          />
          <label htmlFor={`${id}-open`} className="text-sm">
            Open
          </label>
        </span>
        {hours ? (
          <span className="flex items-center gap-2">
            <Input
              type="time"
              className="w-32"
              aria-label={`${label} opening time`}
              aria-invalid={Boolean(nested?.open)}
              aria-describedby={error ? `${id}-error` : undefined}
              value={hours.open}
              disabled={disabled}
              onBlur={field.onBlur}
              onChange={(event) => field.onChange({ ...hours, open: event.target.value })}
            />
            <span className="text-sm text-muted-foreground">to</span>
            <Input
              type="time"
              className="w-32"
              aria-label={`${label} closing time`}
              aria-invalid={Boolean(nested?.close)}
              aria-describedby={error ? `${id}-error` : undefined}
              value={hours.close}
              disabled={disabled}
              onBlur={field.onBlur}
              onChange={(event) => field.onChange({ ...hours, close: event.target.value })}
            />
          </span>
        ) : (
          <span className="text-sm text-muted-foreground">Closed</span>
        )}
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

interface BusinessFormProps {
  profile: BusinessProfile;
  canManage: boolean;
}

export function BusinessForm({ profile, canManage }: BusinessFormProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const timezones = useMemo(() => {
    const known = supportedTimezones();
    // The saved zone must stay selectable even if this browser does not list it.
    return known.includes(profile.timezone) ? known : [profile.timezone, ...known];
  }, [profile.timezone]);

  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<FormValues, unknown, UpdateBusinessProfileInput>({
    resolver: zodResolver(updateBusinessProfileSchema),
    defaultValues: toFormValues(profile),
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = await api.business.update(values);
      reset(toFormValues(saved));
      queryClient.setQueryData(queryKeys.business, saved);
      toast({ title: 'Settings saved' });
      // The business name, currency, and time zone are part of the session.
      await queryClient.invalidateQueries({ queryKey: queryKeys.me });
    } catch (error) {
      reportFormError(error, setError, { fields: SERVER_FIELDS });
    }
  });

  const locked = !canManage || isSubmitting;

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      {!canManage && <Alert variant="info">You can view these settings but not change them.</Alert>}

      {/* A disabled fieldset disables every control inside it. */}
      <fieldset disabled={locked} className="flex min-w-0 flex-col gap-6">
        <legend className="sr-only">Business settings</legend>

        <Card id={SECTIONS.profile.id} className="scroll-mt-24">
          <SectionHeader
            section={SECTIONS.profile}
            description={<>How your business is named and reached.</>}
          />
          <CardContent className="flex flex-col gap-4">
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <Field label="Business name" error={errors.name?.message}>
                {(props) => <Input autoComplete="organization" {...props} {...register('name')} />}
              </Field>
              <Field
                label="Legal name"
                hint="Optional. The registered name, if different."
                error={errors.legalName?.message}
              >
                {(props) => <Input autoComplete="off" {...props} {...register('legalName')} />}
              </Field>
              <Field label="Contact email" error={errors.contactEmail?.message}>
                {(props) => (
                  <Input type="email" autoComplete="off" {...props} {...register('contactEmail')} />
                )}
              </Field>
              <Field label="Contact phone" error={errors.contactPhone?.message}>
                {(props) => (
                  <Input type="tel" autoComplete="off" {...props} {...register('contactPhone')} />
                )}
              </Field>
            </div>
            <Field label="Address line" error={errors.addressLine?.message}>
              {(props) => <Input autoComplete="off" {...props} {...register('addressLine')} />}
            </Field>
            <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="City" error={errors.city?.message}>
                {(props) => <Input autoComplete="off" {...props} {...register('city')} />}
              </Field>
              <Field label="Province" error={errors.province?.message}>
                {(props) => <Input autoComplete="off" {...props} {...register('province')} />}
              </Field>
              <Field label="Postal code" error={errors.postalCode?.message}>
                {(props) => (
                  <Input autoComplete="off" maxLength={12} {...props} {...register('postalCode')} />
                )}
              </Field>
              <Field
                label="Country"
                hint="Two-letter code, for example PH."
                error={errors.country?.message}
              >
                {(props) => (
                  <Input
                    autoComplete="off"
                    maxLength={2}
                    className="uppercase"
                    {...props}
                    {...register('country')}
                  />
                )}
              </Field>
            </div>
            <div className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Public address</span>
              <code className="text-muted-foreground">/{profile.slug}</code>
            </div>
          </CardContent>
        </Card>

        <Card id={SECTIONS.regional.id} className="scroll-mt-24">
          <SectionHeader
            section={SECTIONS.regional}
            description={<>The currency you charge in and the time zone you work in.</>}
          />
          <CardContent className="grid items-start gap-4 sm:grid-cols-2">
            <Field
              label="Currency"
              hint="Three-letter code, for example PHP."
              error={errors.currency?.message}
            >
              {(props) => (
                <Input
                  autoComplete="off"
                  maxLength={3}
                  className="uppercase"
                  {...props}
                  {...register('currency')}
                />
              )}
            </Field>
            <Field label="Time zone" error={errors.timezone?.message}>
              {(props) => (
                <Select {...props} {...register('timezone')}>
                  {timezones.map((zone) => (
                    <option key={zone} value={zone}>
                      {zone}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </CardContent>
        </Card>

        <Card id={SECTIONS.tax.id} className="scroll-mt-24">
          <SectionHeader
            section={SECTIONS.tax}
            description={<>How tax is applied to what you charge.</>}
          />
          <CardContent className="flex flex-col gap-4">
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <Field label="Tax registration number" error={errors.taxRegistrationNo?.message}>
                {(props) => (
                  <Input autoComplete="off" {...props} {...register('taxRegistrationNo')} />
                )}
              </Field>
              <Field label="Tax rate (%)" error={errors.taxRate?.message}>
                {(props) => (
                  <Input
                    inputMode="decimal"
                    autoComplete="off"
                    {...props}
                    {...register('taxRate')}
                  />
                )}
              </Field>
            </div>
            <Field
              label="Prices include tax"
              error={errors.taxInclusive?.message}
              className="flex-row-reverse items-center justify-end gap-3"
            >
              {(props) => <Checkbox {...props} {...register('taxInclusive')} />}
            </Field>
          </CardContent>
        </Card>

        <Card id={SECTIONS.hours.id} className="scroll-mt-24">
          <SectionHeader
            section={SECTIONS.hours}
            description={<>When the business is open, in its own time zone.</>}
          />
          <CardContent>
            <div className="divide-y divide-border">
              {WEEKDAYS.map((day) => (
                <DayHoursRow key={day} day={day} control={control} disabled={locked} />
              ))}
            </div>
          </CardContent>
        </Card>

        <Card id={SECTIONS.policies.id} className="scroll-mt-24">
          <SectionHeader
            section={SECTIONS.policies}
            description={<>Shown to customers when they book and rent.</>}
          />
          <CardContent className="flex flex-col gap-4">
            <Field label="Booking policy" error={errors.bookingPolicy?.message}>
              {(props) => <Textarea maxLength={5000} {...props} {...register('bookingPolicy')} />}
            </Field>
            <Field label="Rental policy" error={errors.rentalPolicy?.message}>
              {(props) => <Textarea maxLength={5000} {...props} {...register('rentalPolicy')} />}
            </Field>
            <Field label="Cancellation policy" error={errors.cancellationPolicy?.message}>
              {(props) => (
                <Textarea maxLength={5000} {...props} {...register('cancellationPolicy')} />
              )}
            </Field>
          </CardContent>
        </Card>

        <Card id={SECTIONS.payments.id} className="scroll-mt-24">
          <SectionHeader
            section={SECTIONS.payments}
            description={<>What a customer must have paid before units go out.</>}
          />
          <CardContent>
            <Field
              label="Payment before hand-over"
              hint="A booking that has not paid this cannot be handed over, unless someone who manages rentals lets it go ahead."
              error={errors.handoverPayment?.message}
              className="sm:max-w-sm"
            >
              {(props) => (
                <Select {...props} {...register('handoverPayment')}>
                  <option value="NONE">Nothing required</option>
                  <option value="DEPOSIT">Security deposit</option>
                  <option value="FULL">Rental charges and deposit</option>
                </Select>
              )}
            </Field>
          </CardContent>
        </Card>
      </fieldset>

      {canManage && (
        <div className="sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-end gap-3 border-t border-border bg-background px-4 py-3 sm:-mx-6 sm:px-6">
          {errors.root?.message && (
            <Alert variant="danger" className="flex-1">
              {errors.root.message}
            </Alert>
          )}
          {isDirty && !errors.root && (
            <span className="text-sm text-muted-foreground">You have unsaved changes.</span>
          )}
          <SubmitButton pending={isSubmitting} disabled={!isDirty}>
            Save changes
          </SubmitButton>
        </div>
      )}
    </form>
  );
}
