'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { PRICING_RULE_TYPES, type PricingRuleInfo, type PricingRuleType } from '@rentflow/types';
import { Alert, Checkbox, Field, Input, Select, useToast } from '@rentflow/ui';
import { pricingRuleSchema, type PricingRuleInput } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useController, useForm, useWatch } from 'react-hook-form';
import type { z } from 'zod';
import { FormFooter } from '@/components/inventory/form-footer';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { numberFieldMessage, reportFormError } from '@/lib/errors';
import { asNumber } from '@/lib/form';
import { queryKeys } from '@/lib/query-keys';
import {
  DurationInput,
  durationMinutes,
  toDurationDraft,
  type DurationDraft,
} from './duration-input';
import { DAY_NAMES, RULE_TYPE_HINTS, RULE_TYPE_LABELS } from './labels';
import {
  BranchField,
  ScopeFields,
  scopeIds,
  scopeMissingMessage,
  toScopeDraft,
} from './scope-fields';

const FIELDS = [
  'name',
  'type',
  'categoryId',
  'productId',
  'branchId',
  'conditions.daysOfWeek',
  'conditions.startTime',
  'conditions.endTime',
  'conditions.startDate',
  'conditions.endDate',
  'conditions.customerTag',
  'conditions.minDurationMinutes',
  'adjustmentPercent',
  'priority',
] as const;

const WEEKEND_DAYS = [5, 6];
const DISCOUNT_ONLY: readonly PricingRuleType[] = ['CUSTOMER', 'LONG_TERM'];

/** An input left empty means the condition is not set. */
const emptyAsUnset = (value: unknown) =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;

interface PricingRuleFormProps {
  /** The rule being edited. Leave out to add one. */
  rule?: PricingRuleInfo;
  onDone: () => void;
}

export function PricingRuleForm({ rule, onDone }: PricingRuleFormProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const baseId = useId();
  const [scope, setScope] = useState(() => toScopeDraft(rule));
  const [scopeError, setScopeError] = useState<string>();
  const [duration, setDuration] = useState<DurationDraft>(() =>
    toDurationDraft(rule?.conditions.minDurationMinutes, 'DAY'),
  );

  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting, isSubmitted },
  } = useForm<z.input<typeof pricingRuleSchema>, unknown, PricingRuleInput>({
    resolver: zodResolver(pricingRuleSchema),
    defaultValues: {
      name: rule?.name ?? '',
      type: rule?.type ?? 'PEAK',
      categoryId: null,
      productId: null,
      branchId: rule?.branch?.id ?? null,
      conditions: rule?.conditions ?? {},
      adjustmentPercent: rule?.adjustmentPercent ?? '',
      priority: rule?.priority ?? 0,
      isActive: rule?.isActive ?? true,
    },
  });
  const { field: days } = useController({ control, name: 'conditions.daysOfWeek' });
  const [type, branchId] = useWatch({ control, name: ['type', 'branchId'] });
  const chosenDays = days.value ?? [];
  const timed = type === 'PEAK' || type === 'OFF_PEAK';
  const discountOnly = DISCOUNT_ONLY.includes(type);

  const onSubmit = handleSubmit(async (values) => {
    const ids = scopeIds(scope);
    if (!ids) {
      setScopeError(scopeMissingMessage(scope));
      return;
    }
    try {
      const body = { ...values, ...ids };
      if (rule) await api.pricing.rules.update(rule.id, body);
      else await api.pricing.rules.create(body);
      toast({
        title: rule ? 'Pricing rule updated' : 'Pricing rule added',
        description: body.name,
      });
      onDone();
      await queryClient.invalidateQueries({ queryKey: queryKeys.pricing.all });
    } catch (error) {
      reportFormError(error, setError, { fields: FIELDS });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field
          label="Name"
          hint="Shown on quotes, for example “Evening peak”."
          error={errors.name?.message}
        >
          {(props) => <Input autoComplete="off" maxLength={80} {...props} {...register('name')} />}
        </Field>
        <Field label="Kind of rule" hint={RULE_TYPE_HINTS[type]} error={errors.type?.message}>
          {(props) => (
            <Select
              {...props}
              {...register('type', {
                // Conditions belong to one kind of rule; they do not carry over to another.
                onChange: (event: { target: { value: PricingRuleType } }) => {
                  setValue(
                    'conditions',
                    event.target.value === 'WEEKEND' ? { daysOfWeek: WEEKEND_DAYS } : {},
                  );
                  setDuration(toDurationDraft(null, 'DAY'));
                },
              })}
            >
              {PRICING_RULE_TYPES.map((value) => (
                <option key={value} value={value}>
                  {RULE_TYPE_LABELS[value]}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>

      {timed && (
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field
            label="From"
            hint="24-hour time, such as 17:00."
            error={errors.conditions?.startTime?.message}
          >
            {(props) => (
              <Input
                inputMode="numeric"
                placeholder="17:00"
                maxLength={5}
                className="tabular-nums"
                {...props}
                {...register('conditions.startTime', { setValueAs: emptyAsUnset })}
              />
            )}
          </Field>
          <Field
            label="Until"
            hint="Use 24:00 for the end of the day."
            error={errors.conditions?.endTime?.message}
          >
            {(props) => (
              <Input
                inputMode="numeric"
                placeholder="21:00"
                maxLength={5}
                className="tabular-nums"
                {...props}
                {...register('conditions.endTime', { setValueAs: emptyAsUnset })}
              />
            )}
          </Field>
        </div>
      )}
      {(timed || type === 'WEEKEND') && (
        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">
            {timed ? 'On these days' : 'Days that count as the weekend'}
          </legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {DAY_NAMES.map((day, index) => (
              <span key={day} className="flex items-center gap-2">
                <Checkbox
                  id={`${baseId}-day-${index}`}
                  checked={chosenDays.includes(index)}
                  onChange={(event) =>
                    days.onChange(
                      event.target.checked
                        ? [...chosenDays, index].sort((a, b) => a - b)
                        : chosenDays.filter((other) => other !== index),
                    )
                  }
                />
                <label htmlFor={`${baseId}-day-${index}`} className="text-sm">
                  {day}
                </label>
              </span>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {timed
              ? 'Leave every day unticked to apply on all days.'
              : 'With no day ticked, Saturday and Sunday are used.'}
          </p>
          {errors.conditions?.daysOfWeek?.message && (
            <p role="alert" className="text-xs font-medium text-destructive">
              {errors.conditions.daysOfWeek.message}
            </p>
          )}
        </fieldset>
      )}
      {type === 'HOLIDAY' && (
        <Alert variant="info">
          Applies on the holidays listed in{' '}
          <TextLink href="/app/settings">Business settings</TextLink>.
        </Alert>
      )}
      {type === 'SEASONAL' && (
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field label="First day" error={errors.conditions?.startDate?.message}>
            {(props) => (
              <Input
                type="date"
                {...props}
                {...register('conditions.startDate', { setValueAs: emptyAsUnset })}
              />
            )}
          </Field>
          <Field label="Last day" error={errors.conditions?.endDate?.message}>
            {(props) => (
              <Input
                type="date"
                {...props}
                {...register('conditions.endDate', { setValueAs: emptyAsUnset })}
              />
            )}
          </Field>
        </div>
      )}
      {type === 'CUSTOMER' && (
        <Field
          label="Customer group"
          hint="The group name as it is entered on a quote, for example VIP or Corporate."
          error={errors.conditions?.customerTag?.message}
        >
          {(props) => (
            <Input
              autoComplete="off"
              maxLength={40}
              {...props}
              {...register('conditions.customerTag', { setValueAs: emptyAsUnset })}
            />
          )}
        </Field>
      )}
      {type === 'LONG_TERM' && (
        <DurationInput
          label="Applies to rentals of at least"
          error={numberFieldMessage(errors.conditions?.minDurationMinutes)}
          className="sm:max-w-xs"
          value={duration}
          onChange={(next) => {
            setDuration(next);
            setValue('conditions.minDurationMinutes', durationMinutes(next) ?? undefined, {
              shouldValidate: isSubmitted,
            });
          }}
        />
      )}

      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field
          label="Price change (%)"
          hint={
            discountOnly
              ? 'This kind of rule is a discount. Enter a negative number, such as -10 for 10% off.'
              : 'Enter 20 to add 20%, or -10 to take 10% off.'
          }
          error={errors.adjustmentPercent?.message}
        >
          {(props) => (
            <Input
              autoComplete="off"
              inputMode="decimal"
              maxLength={8}
              placeholder={discountOnly ? '-10' : '20'}
              {...props}
              {...register('adjustmentPercent')}
            />
          )}
        </Field>
        {!discountOnly && (
          <Field
            label="Priority"
            hint="When two rules cover the same time, the higher number is used."
            error={numberFieldMessage(errors.priority)}
          >
            {(props) => (
              <Input
                type="number"
                min={0}
                max={1000}
                {...props}
                {...register('priority', { setValueAs: asNumber })}
              />
            )}
          </Field>
        )}
      </div>

      <ScopeFields
        value={scope}
        allLabel="Every product"
        error={scopeError ?? errors.productId?.message ?? errors.categoryId?.message}
        onChange={(next) => {
          setScope(next);
          setScopeError(undefined);
        }}
      />
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <BranchField
          value={branchId ?? ''}
          saved={rule?.branch}
          error={errors.branchId?.message}
          onChange={(value) => setValue('branchId', value || null, { shouldDirty: true })}
        />
      </div>
      <div className="flex items-center gap-3">
        <Checkbox id={`${baseId}-active`} {...register('isActive')} />
        <label htmlFor={`${baseId}-active`} className="text-sm font-medium">
          Active
        </label>
      </div>

      <FormFooter pending={isSubmitting} onCancel={onDone}>
        {rule ? 'Save changes' : 'Add rule'}
      </FormFooter>
    </form>
  );
}
