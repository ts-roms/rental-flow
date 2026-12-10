'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ADD_ON_PRICING_TYPES, type AddOnInfo } from '@rentflow/types';
import { Alert, Checkbox, Field, Input, Select, useToast } from '@rentflow/ui';
import { addOnSchema, type AddOnInput } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import type { z } from 'zod';
import { FormFooter } from '@/components/inventory/form-footer';
import { api } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { reportFormError } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { ADD_ON_PRICING_LABELS } from './labels';
import { ScopeFields, scopeIds, scopeMissingMessage, toScopeDraft } from './scope-fields';

const FIELDS = ['name', 'description', 'pricingType', 'amount', 'categoryId', 'productId'] as const;

interface AddOnFormProps {
  /** The add-on being edited. Leave out to add one. */
  addOn?: AddOnInfo;
  onDone: () => void;
}

export function AddOnForm({ addOn, onDone }: AddOnFormProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const baseId = useId();
  const currency = useSession().tenant?.currency ?? '';
  const [scope, setScope] = useState(() => toScopeDraft(addOn));
  const [scopeError, setScopeError] = useState<string>();

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof addOnSchema>, unknown, AddOnInput>({
    resolver: zodResolver(addOnSchema),
    defaultValues: {
      name: addOn?.name ?? '',
      description: addOn?.description ?? '',
      pricingType: addOn?.pricingType ?? 'FLAT',
      amount: addOn?.amount ?? '',
      isMandatory: addOn?.isMandatory ?? false,
      categoryId: null,
      productId: null,
      isActive: addOn?.isActive ?? true,
    },
  });
  const pricingType = useWatch({ control, name: 'pricingType' });
  const percent = pricingType === 'PERCENT';

  const onSubmit = handleSubmit(async (values) => {
    const ids = scopeIds(scope);
    if (!ids) {
      setScopeError(scopeMissingMessage(scope));
      return;
    }
    try {
      const body = { ...values, ...ids };
      if (addOn) await api.pricing.addOns.update(addOn.id, body);
      else await api.pricing.addOns.create(body);
      toast({ title: addOn ? 'Add-on updated' : 'Add-on added', description: body.name });
      onDone();
      await queryClient.invalidateQueries({ queryKey: queryKeys.pricing.all });
    } catch (error) {
      reportFormError(error, setError, { fields: FIELDS });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <Field label="Name" error={errors.name?.message}>
        {(props) => <Input autoComplete="off" maxLength={80} {...props} {...register('name')} />}
      </Field>
      <Field label="Description (optional)" error={errors.description?.message}>
        {(props) => (
          <Input autoComplete="off" maxLength={300} {...props} {...register('description')} />
        )}
      </Field>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label="Charged as" error={errors.pricingType?.message}>
          {(props) => (
            <Select {...props} {...register('pricingType')}>
              {ADD_ON_PRICING_TYPES.map((value) => (
                <option key={value} value={value}>
                  {ADD_ON_PRICING_LABELS[value]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label={percent ? 'Percent (%)' : `Amount${currency ? ` (${currency})` : ''}`}
          hint={
            pricingType === 'PER_HOUR'
              ? 'Charged for every started hour.'
              : pricingType === 'PER_DAY'
                ? 'Charged for every started day.'
                : undefined
          }
          error={errors.amount?.message}
        >
          {(props) => (
            <Input
              autoComplete="off"
              inputMode="decimal"
              maxLength={12}
              {...props}
              {...register('amount')}
            />
          )}
        </Field>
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
      <div className="flex items-start gap-3">
        <Checkbox
          id={`${baseId}-mandatory`}
          className="mt-0.5"
          aria-describedby={`${baseId}-mandatory-hint`}
          {...register('isMandatory')}
        />
        <div className="flex flex-col gap-0.5 text-sm">
          <label htmlFor={`${baseId}-mandatory`} className="font-medium">
            Always charged
          </label>
          <span id={`${baseId}-mandatory-hint`} className="text-muted-foreground">
            A service fee added to every rental it applies to. Leave unticked for an extra the
            customer can choose.
          </span>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <Checkbox id={`${baseId}-active`} {...register('isActive')} />
        <label htmlFor={`${baseId}-active`} className="text-sm font-medium">
          Active
        </label>
      </div>
      <FormFooter pending={isSubmitting} onCancel={onDone}>
        {addOn ? 'Save changes' : 'Add'}
      </FormFooter>
    </form>
  );
}
