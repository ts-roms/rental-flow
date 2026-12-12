'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { FEATURE_KEYS, FEATURES, type FeatureKey, type PlanInfo } from '@rentflow/types';
import { Alert, Button, Checkbox, Field, Input, Textarea, useToast } from '@rentflow/ui';
import { planSchema, type PlanInput } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useId } from 'react';
import { useController, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { numberFieldMessage, reportFormError } from '@/lib/errors';
import { asNumber, asNumberOrNull, asTextOrNull } from '@/lib/form';
import { queryKeys } from '@/lib/query-keys';

interface PlanFormProps {
  /** The plan being edited. Leave out to create one. */
  plan?: PlanInfo;
  onDone: () => void;
}

type FormValues = z.input<typeof planSchema>;

const FIELDS = [
  'key',
  'name',
  'description',
  'currency',
  'monthlyPrice',
  'annualPrice',
  'trialDays',
  'maxUsers',
  'maxBranches',
  'maxStorageMb',
  'maxBookingsPerMonth',
  'maxBusinessTypes',
  'features',
  'isPublic',
  'isActive',
  'sortOrder',
] as const;

const LIMITS = [
  { name: 'maxUsers', label: 'Users' },
  { name: 'maxBranches', label: 'Branches' },
  { name: 'maxStorageMb', label: 'Storage (MB)' },
  { name: 'maxBookingsPerMonth', label: 'Bookings per month' },
  { name: 'maxBusinessTypes', label: 'Main categories' },
] as const;

function defaults(plan: PlanInfo | undefined): FormValues {
  return {
    key: plan?.key ?? '',
    name: plan?.name ?? '',
    description: plan?.description ?? '',
    currency: plan?.currency ?? 'PHP',
    monthlyPrice: plan?.monthlyPrice ?? null,
    annualPrice: plan?.annualPrice ?? null,
    trialDays: plan?.trialDays ?? 14,
    maxUsers: plan?.limits.maxUsers ?? null,
    maxBranches: plan?.limits.maxBranches ?? null,
    maxStorageMb: plan?.limits.maxStorageMb ?? null,
    maxBookingsPerMonth: plan?.limits.maxBookingsPerMonth ?? null,
    maxBusinessTypes: plan?.limits.maxBusinessTypes ?? null,
    features: plan?.features ?? [],
    isPublic: plan?.isPublic ?? true,
    isActive: plan?.isActive ?? true,
    sortOrder: plan?.sortOrder ?? 0,
  };
}

export function PlanForm({ plan, onDone }: PlanFormProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const baseId = useId();

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues, unknown, PlanInput>({
    resolver: zodResolver(planSchema),
    defaultValues: defaults(plan),
  });
  const { field: features } = useController({ control, name: 'features' });

  function toggleFeature(key: FeatureKey, checked: boolean) {
    features.onChange(
      checked ? [...features.value, key] : features.value.filter((held) => held !== key),
    );
  }

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = plan
        ? await api.platform.plans.update(plan.id, values)
        : await api.platform.plans.create(values);
      toast({ title: plan ? 'Plan updated' : 'Plan created', description: saved.name });
      onDone();
      // Plans appear on the dashboard, tenant pages, and platform settings too.
      await queryClient.invalidateQueries({ queryKey: queryKeys.platform.all });
    } catch (error) {
      reportFormError(error, setError, { fields: FIELDS, codes: { CONFLICT: 'key' } });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}

      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field
          label="Key"
          hint={
            plan
              ? 'The key identifies the plan and cannot be changed.'
              : 'Capital letters, numbers, and underscores. Cannot be changed later.'
          }
          error={errors.key?.message}
        >
          {(props) => (
            <Input
              autoComplete="off"
              maxLength={41}
              className="uppercase read-only:bg-muted read-only:text-muted-foreground"
              readOnly={Boolean(plan)}
              {...props}
              {...register('key')}
            />
          )}
        </Field>
        <Field label="Name" error={errors.name?.message}>
          {(props) => <Input autoComplete="off" maxLength={60} {...props} {...register('name')} />}
        </Field>
      </div>
      <Field label="Description" hint="Optional." error={errors.description?.message}>
        {(props) => <Textarea rows={2} maxLength={300} {...props} {...register('description')} />}
      </Field>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-sm font-semibold">Pricing</legend>
        <div className="grid items-start gap-4 sm:grid-cols-3">
          <Field label="Currency" error={errors.currency?.message}>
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
          <Field
            label="Monthly price"
            hint="Empty means custom pricing."
            error={errors.monthlyPrice?.message}
          >
            {(props) => (
              <Input
                inputMode="decimal"
                autoComplete="off"
                {...props}
                {...register('monthlyPrice', { setValueAs: asTextOrNull })}
              />
            )}
          </Field>
          <Field
            label="Annual price"
            hint="Empty means custom pricing."
            error={errors.annualPrice?.message}
          >
            {(props) => (
              <Input
                inputMode="decimal"
                autoComplete="off"
                {...props}
                {...register('annualPrice', { setValueAs: asTextOrNull })}
              />
            )}
          </Field>
        </div>
        <div className="grid items-start gap-4 sm:grid-cols-3">
          <Field label="Trial days" error={numberFieldMessage(errors.trialDays)}>
            {(props) => (
              <Input
                type="number"
                min={0}
                max={365}
                step={1}
                {...props}
                {...register('trialDays', { setValueAs: asNumber })}
              />
            )}
          </Field>
          <Field
            label="Sort order"
            hint="Lower numbers are listed first."
            error={numberFieldMessage(errors.sortOrder)}
          >
            {(props) => (
              <Input
                type="number"
                min={0}
                max={1000}
                step={1}
                {...props}
                {...register('sortOrder', { setValueAs: asNumber })}
              />
            )}
          </Field>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-semibold">Limits</legend>
        <p className="text-xs text-muted-foreground">Leave a limit empty for unlimited.</p>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          {LIMITS.map((limit) => (
            <Field
              key={limit.name}
              label={limit.label}
              error={numberFieldMessage(errors[limit.name])}
            >
              {(props) => (
                <Input
                  type="number"
                  min={0}
                  step={1}
                  placeholder="Unlimited"
                  {...props}
                  {...register(limit.name, { setValueAs: asNumberOrNull })}
                />
              )}
            </Field>
          ))}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2.5">
        <legend className="mb-3 text-sm font-semibold">Features</legend>
        {errors.features?.message && (
          <p role="alert" className="text-xs font-medium text-destructive">
            {errors.features.message}
          </p>
        )}
        {FEATURE_KEYS.map((key) => {
          const id = `${baseId}-${key}`;
          return (
            <div key={key} className="flex items-center gap-3">
              <Checkbox
                id={id}
                checked={features.value.includes(key)}
                disabled={isSubmitting}
                onChange={(event) => toggleFeature(key, event.target.checked)}
              />
              <label htmlFor={id} className="text-sm">
                {FEATURES[key]}
              </label>
            </div>
          );
        })}
      </fieldset>

      <fieldset className="flex flex-col gap-2.5">
        <legend className="mb-3 text-sm font-semibold">Availability</legend>
        <div className="flex items-start gap-3">
          <Checkbox
            id={`${baseId}-public`}
            className="mt-0.5"
            aria-describedby={`${baseId}-public-hint`}
            {...register('isPublic')}
          />
          <div className="flex flex-col gap-0.5 text-sm">
            <label htmlFor={`${baseId}-public`} className="font-medium">
              Public
            </label>
            <span id={`${baseId}-public-hint`} className="text-muted-foreground">
              Businesses can choose this plan themselves. A hidden plan can only be assigned by an
              administrator.
            </span>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <Checkbox
            id={`${baseId}-active`}
            className="mt-0.5"
            aria-describedby={`${baseId}-active-hint`}
            {...register('isActive')}
          />
          <div className="flex flex-col gap-0.5 text-sm">
            <label htmlFor={`${baseId}-active`} className="font-medium">
              Active
            </label>
            <span id={`${baseId}-active-hint`} className="text-muted-foreground">
              An inactive plan is not offered to anyone.
            </span>
          </div>
        </div>
      </fieldset>

      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <SubmitButton pending={isSubmitting}>{plan ? 'Save changes' : 'Create plan'}</SubmitButton>
      </div>
    </form>
  );
}
