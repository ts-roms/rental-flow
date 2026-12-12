'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { PlanInfo, PlatformSettings } from '@rentflow/types';
import { Alert, Card, CardContent, Checkbox, Field, Input, Select, useToast } from '@rentflow/ui';
import { platformSettingsSchema, type PlatformSettingsInput } from '@rentflow/validation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { numberFieldMessage, reportFormError } from '@/lib/errors';
import { asNumber, asTextOrNull } from '@/lib/form';
import { usePlatformPlans } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';

interface SettingsFormProps {
  settings: PlatformSettings;
  plans: readonly PlanInfo[];
}

function SettingsForm({ settings, plans }: SettingsFormProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const baseId = useId();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<z.input<typeof platformSettingsSchema>, unknown, PlatformSettingsInput>({
    resolver: zodResolver(platformSettingsSchema),
    defaultValues: settings,
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = await api.platform.settings.update(values);
      reset(saved);
      queryClient.setQueryData(queryKeys.platform.settings, saved);
      toast({ title: 'Platform settings saved' });
    } catch (error) {
      reportFormError(error, setError, {
        fields: [
          'tenantApprovalRequired',
          'defaultPlanKey',
          'invoiceDueDays',
          'gracePeriodDays',
          'taxRate',
          'trialArchiveDays',
          'trialPurgeDays',
          'demoPrices',
          'extraCategoryPrice',
        ],
      });
    }
  });

  // Active plans, plus the saved default even if it has since been deactivated.
  const choices = plans.filter((plan) => plan.isActive || plan.key === settings.defaultPlanKey);
  const defaultKnown = choices.some((plan) => plan.key === settings.defaultPlanKey);

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}

      <div className="flex items-start gap-3">
        <Checkbox
          id={`${baseId}-approval`}
          className="mt-0.5"
          aria-describedby={`${baseId}-approval-hint`}
          {...register('tenantApprovalRequired')}
        />
        <div className="flex flex-col gap-0.5 text-sm">
          <label htmlFor={`${baseId}-approval`} className="font-medium">
            Require approval for new businesses
          </label>
          <span id={`${baseId}-approval-hint`} className="text-muted-foreground">
            A newly registered business waits as pending until an administrator approves it.
          </span>
        </div>
      </div>

      <div className="flex items-start gap-3">
        <Checkbox
          id={`${baseId}-demo-prices`}
          className="mt-0.5"
          aria-describedby={`${baseId}-demo-prices-hint`}
          {...register('demoPrices')}
        />
        <div className="flex flex-col gap-0.5 text-sm">
          <label htmlFor={`${baseId}-demo-prices`} className="font-medium">
            Mark plan prices as demo prices
          </label>
          <span id={`${baseId}-demo-prices-hint`} className="text-muted-foreground">
            The pricing page and each business&apos;s billing page say the amounts are for
            demonstration and not the actual prices. Switch this off once the prices are final.
          </span>
        </div>
      </div>

      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field
          label="Default plan"
          hint="The plan a new business starts its trial on."
          error={errors.defaultPlanKey?.message}
        >
          {(control) => (
            <Select {...control} {...register('defaultPlanKey')}>
              {!defaultKnown && (
                <option value={settings.defaultPlanKey}>{settings.defaultPlanKey}</option>
              )}
              {choices.map((plan) => (
                <option key={plan.key} value={plan.key}>
                  {plan.name} ({plan.key}){!plan.isActive && ' — inactive'}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label="Tax rate (%)"
          hint="Added to subscription invoices."
          error={errors.taxRate?.message}
        >
          {(control) => (
            <Input inputMode="decimal" autoComplete="off" {...control} {...register('taxRate')} />
          )}
        </Field>
        <Field
          label="Invoice due days"
          hint="Days between issuing an invoice and its due date."
          error={numberFieldMessage(errors.invoiceDueDays)}
        >
          {(control) => (
            <Input
              type="number"
              min={0}
              max={90}
              step={1}
              {...control}
              {...register('invoiceDueDays', { setValueAs: asNumber })}
            />
          )}
        </Field>
        <Field
          label="Grace period days"
          hint="Days past due before an unpaid subscription expires."
          error={numberFieldMessage(errors.gracePeriodDays)}
        >
          {(control) => (
            <Input
              type="number"
              min={0}
              max={90}
              step={1}
              {...control}
              {...register('gracePeriodDays', { setValueAs: asNumber })}
            />
          )}
        </Field>
        <Field
          label="Archive unpaid trials after (days)"
          hint="A trial that ends unpaid is locked at once. After this many more days unpaid, the business is archived; you can restore it."
          error={numberFieldMessage(errors.trialArchiveDays)}
        >
          {(control) => (
            <Input
              type="number"
              min={0}
              max={90}
              step={1}
              {...control}
              {...register('trialArchiveDays', { setValueAs: asNumber })}
            />
          )}
        </Field>
        <Field
          label="Remove archived unpaid trials after (days)"
          hint="An unpaid trial that stays archived this long is deleted for good: its records, files and sign-ins. This cannot be undone. A business that ever paid is never removed."
          error={numberFieldMessage(errors.trialPurgeDays)}
        >
          {(control) => (
            <Input
              type="number"
              min={1}
              max={365}
              step={1}
              {...control}
              {...register('trialPurgeDays', { setValueAs: asNumber })}
            />
          )}
        </Field>
        <Field
          label="Price of an extra main category, per month"
          hint="What a business pays for each main category beyond its plan's; a year costs twelve times this. Leave empty to stop selling extras: a business that needs more must upgrade."
          error={errors.extraCategoryPrice?.message}
        >
          {(control) => (
            <Input
              inputMode="decimal"
              autoComplete="off"
              placeholder="Not sold"
              {...control}
              {...register('extraCategoryPrice', { setValueAs: asTextOrNull })}
            />
          )}
        </Field>
      </div>

      <div className="flex justify-end">
        <SubmitButton pending={isSubmitting} disabled={!isDirty}>
          Save changes
        </SubmitButton>
      </div>
    </form>
  );
}

export function PlatformSettingsCard() {
  const settings = useQuery({
    queryKey: queryKeys.platform.settings,
    queryFn: ({ signal }) => api.platform.settings.get({ signal }),
  });
  const plans = usePlatformPlans();

  return (
    <Card>
      {settings.isPending || plans.isPending ? (
        <RowsSkeleton label="Loading platform settings" rows={5} />
      ) : settings.isError ? (
        <ErrorState
          subject="the platform settings"
          error={settings.error}
          onRetry={() => void settings.refetch()}
          retrying={settings.isFetching}
        />
      ) : plans.isError ? (
        <ErrorState
          subject="the plans"
          error={plans.error}
          onRetry={() => void plans.refetch()}
          retrying={plans.isFetching}
        />
      ) : (
        <CardContent className="pt-5">
          <SettingsForm settings={settings.data} plans={plans.data} />
        </CardContent>
      )}
    </Card>
  );
}
