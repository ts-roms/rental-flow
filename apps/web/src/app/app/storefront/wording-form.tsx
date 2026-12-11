'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { StorefrontSettings } from '@rentflow/types';
import {
  Alert,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Field,
  Input,
  Textarea,
  useToast,
} from '@rentflow/ui';
import { storefrontSettingsSchema, type StorefrontSettingsInput } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useForm, type Path } from 'react-hook-form';
import type { z } from 'zod';
import {
  DurationInput,
  durationMinutes,
  toDurationDraft,
  type DurationDraft,
} from '@/components/pricing/duration-input';
import { PlanNotice, useFeature } from '@/components/plan-feature';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { numberFieldMessage, reportFormError } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';

type FormValues = z.input<typeof storefrontSettingsSchema>;

const SERVER_FIELDS: readonly Path<FormValues>[] = [
  'tagline',
  'about',
  'onlineBookingEnabled',
  'onlineHoldMinutes',
  'paymentInstructions',
];

function toFormValues(settings: StorefrontSettings): FormValues {
  return {
    enabled: settings.enabled,
    tagline: settings.tagline,
    about: settings.about,
    onlineBookingEnabled: settings.onlineBookingEnabled,
    onlineHoldMinutes: settings.onlineHoldMinutes,
    paymentInstructions: settings.paymentInstructions,
  };
}

/** What the public site says, and whether and how customers can book on it. */
export function WordingForm({
  settings,
  canManage,
}: {
  settings: StorefrontSettings;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const baseId = useId();
  const bookingInPlan = useFeature('online_booking');
  const [hold, setHold] = useState<DurationDraft>(() =>
    toDurationDraft(settings.onlineHoldMinutes),
  );

  const {
    register,
    handleSubmit,
    setError,
    setValue,
    reset,
    formState: { errors, isSubmitting, isDirty, isSubmitted },
  } = useForm<FormValues, unknown, StorefrontSettingsInput>({
    resolver: zodResolver(storefrontSettingsSchema),
    defaultValues: toFormValues(settings),
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      // The site is switched on and off on the Status tab, never from this form.
      const saved = await api.storefront.updateSettings({ ...values, enabled: settings.enabled });
      reset(toFormValues(saved));
      setHold(toDurationDraft(saved.onlineHoldMinutes));
      queryClient.setQueryData(queryKeys.storefront.settings, saved);
      toast({ title: 'Public site saved' });
    } catch (error) {
      reportFormError(error, setError, { fields: SERVER_FIELDS });
    }
  });

  function changeHold(next: DurationDraft) {
    setHold(next);
    // An empty or unreadable entry becomes "not a number", which the schema refuses.
    setValue('onlineHoldMinutes', durationMinutes(next) ?? Number.NaN, {
      shouldDirty: true,
      shouldValidate: isSubmitted,
    });
  }

  const locked = !canManage || isSubmitting;

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      {/* A disabled fieldset disables every control inside it. */}
      <fieldset disabled={locked} className="flex min-w-0 flex-col gap-6">
        <legend className="sr-only">Public site wording and booking</legend>

        <Card>
          <CardHeader>
            <CardTitle>Wording</CardTitle>
            <CardDescription>
              How the business introduces itself. Its name, contact details, opening hours, and
              policies come from Settings.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Field
              label="Tagline"
              hint="One line under the business name, for example what you rent out and where."
              error={errors.tagline?.message}
            >
              {(props) => (
                <Input autoComplete="off" maxLength={140} {...props} {...register('tagline')} />
              )}
            </Field>
            <Field
              label="About the business"
              hint="A few paragraphs for the site's front page."
              error={errors.about?.message}
            >
              {(props) => <Textarea rows={6} maxLength={5000} {...props} {...register('about')} />}
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Booking online</CardTitle>
            <CardDescription>
              An online booking waits for your team to confirm it. Until then it holds its units, so
              nobody else can take them.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {!bookingInPlan && (
              <PlanNotice feature="online_booking">
                The site is for browsing only, whatever is chosen here.
              </PlanNotice>
            )}
            <div className="flex items-start gap-3">
              <Checkbox
                id={`${baseId}-booking`}
                className="mt-0.5"
                aria-describedby={`${baseId}-booking-hint`}
                {...register('onlineBookingEnabled')}
              />
              <div className="flex flex-col gap-0.5 text-sm">
                <label htmlFor={`${baseId}-booking`} className="font-medium">
                  Customers can book on the site
                </label>
                <span id={`${baseId}-booking-hint`} className="text-muted-foreground">
                  When this is off, the site shows products, prices, and availability, and customers
                  contact you to book.
                </span>
              </div>
            </div>
            <DurationInput
              label="Hold an unconfirmed booking for"
              hint="Between 15 minutes and 7 days. A booking nobody confirms in this time expires and frees its units."
              error={numberFieldMessage(errors.onlineHoldMinutes)}
              value={hold}
              onChange={changeHold}
              className="sm:max-w-sm"
            />
            <Field
              label="How to pay"
              hint="Shown to customers who owe money on a booking: where and how to pay, and what to send as proof. Do not put card numbers or passwords here."
              error={errors.paymentInstructions?.message}
            >
              {(props) => (
                <Textarea
                  rows={5}
                  maxLength={2000}
                  {...props}
                  {...register('paymentInstructions')}
                />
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
