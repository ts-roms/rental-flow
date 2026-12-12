'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { PlatformTenantDetail } from '@rentflow/types';
import { Alert, Button, Field, Input, Select, useToast } from '@rentflow/ui';
import { adminSubscriptionSchema, type AdminSubscriptionInput } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { INTERVAL_LABELS } from '@/components/billing/status-badges';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { numberFieldMessage, reportFormError } from '@/lib/errors';
import { asNumber } from '@/lib/form';
import { localInputToIso, toLocalInputValue } from '@/lib/format';
import { usePlatformPlans } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';

interface SubscriptionFormProps {
  tenant: PlatformTenantDetail;
  onDone: () => void;
}

export function SubscriptionForm({ tenant, onDone }: SubscriptionFormProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const plans = usePlatformPlans();
  const { subscription } = tenant;
  // A trial's end can only be moved while the subscription is still trialing.
  const trialing = subscription?.status === 'TRIALING';
  const trialEndsAt = trialing ? subscription.trialEndsAt : null;
  const trialEndLocal = trialEndsAt ? toLocalInputValue(new Date(trialEndsAt)) : '';

  const schema = useMemo(
    () =>
      adminSubscriptionSchema.extend({
        planId: z.uuid('Select a plan'),
        // The input holds local wall-clock time to the minute. Left untouched, the
        // exact saved moment is sent back so the trial does not shift by seconds.
        trialEndsAt: z
          .string()
          .transform((value) => {
            if (value === '') return null;
            return value === trialEndLocal && trialEndsAt ? trialEndsAt : localInputToIso(value);
          })
          .pipe(z.iso.datetime('Choose a valid date and time').nullable()),
      }),
    [trialEndLocal, trialEndsAt],
  );

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof schema>, unknown, AdminSubscriptionInput>({
    resolver: zodResolver(schema),
    defaultValues: {
      planId: subscription?.plan.id ?? '',
      interval: subscription?.interval ?? 'MONTHLY',
      extraUsers: subscription?.extras.users ?? 0,
      extraBranches: subscription?.extras.branches ?? 0,
      extraStorageMb: subscription?.extras.storageMb ?? 0,
      extraBusinessTypes: subscription?.extras.businessTypes ?? 0,
      trialEndsAt: trialEndLocal,
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = await api.platform.tenants.setSubscription(tenant.id, values);
      queryClient.setQueryData(queryKeys.platform.tenant(tenant.id), saved);
      toast({ title: 'Subscription updated', description: tenant.name });
      onDone();
      await queryClient.invalidateQueries({ queryKey: queryKeys.platform.all });
    } catch (error) {
      reportFormError(error, setError, {
        fields: [
          'planId',
          'interval',
          'extraUsers',
          'extraBranches',
          'extraStorageMb',
          'extraBusinessTypes',
          'trialEndsAt',
        ],
      });
    }
  });

  if (plans.isPending) return <RowsSkeleton label="Loading plans" />;
  if (plans.isError) {
    return (
      <ErrorState
        subject="the plans"
        error={plans.error}
        onRetry={() => void plans.refetch()}
        retrying={plans.isFetching}
      />
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label="Plan" error={errors.planId?.message}>
          {(control) => (
            <Select {...control} {...register('planId')}>
              <option value="">Select a plan</option>
              {plans.data.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name}
                  {!plan.isActive && ' (inactive)'}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Billing interval" error={errors.interval?.message}>
          {(control) => (
            <Select {...control} {...register('interval')}>
              <option value="MONTHLY">{INTERVAL_LABELS.MONTHLY}</option>
              <option value="ANNUAL">{INTERVAL_LABELS.ANNUAL}</option>
            </Select>
          )}
        </Field>
      </div>
      <div className="grid items-start gap-4 sm:grid-cols-3">
        <Field
          label="Extra users"
          hint="Added to the plan's limit."
          error={numberFieldMessage(errors.extraUsers)}
        >
          {(control) => (
            <Input
              type="number"
              min={0}
              step={1}
              {...control}
              {...register('extraUsers', { setValueAs: asNumber })}
            />
          )}
        </Field>
        <Field
          label="Extra branches"
          hint="Added to the plan's limit."
          error={numberFieldMessage(errors.extraBranches)}
        >
          {(control) => (
            <Input
              type="number"
              min={0}
              step={1}
              {...control}
              {...register('extraBranches', { setValueAs: asNumber })}
            />
          )}
        </Field>
        <Field
          label="Extra main categories"
          hint="Added to the plan's limit, and billed at the add-on price when one is set."
          error={numberFieldMessage(errors.extraBusinessTypes)}
        >
          {(control) => (
            <Input
              type="number"
              min={0}
              max={50}
              step={1}
              {...control}
              {...register('extraBusinessTypes', { setValueAs: asNumber })}
            />
          )}
        </Field>
        <Field
          label="Extra storage (MB)"
          hint="Added to the plan's limit."
          error={numberFieldMessage(errors.extraStorageMb)}
        >
          {(control) => (
            <Input
              type="number"
              min={0}
              step={1}
              {...control}
              {...register('extraStorageMb', { setValueAs: asNumber })}
            />
          )}
        </Field>
      </div>
      {trialing && (
        <Field
          label="Trial ends"
          hint="In your own time zone. Move it to extend or shorten the trial."
          error={errors.trialEndsAt?.message}
        >
          {(control) => <Input type="datetime-local" {...control} {...register('trialEndsAt')} />}
        </Field>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <SubmitButton pending={isSubmitting}>Save subscription</SubmitButton>
      </div>
    </form>
  );
}
