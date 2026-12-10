'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Field, Input, useToast } from '@rentflow/ui';
import { blackoutSchema, type BlackoutInput } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import type { z } from 'zod';
import { FormFooter } from '@/components/inventory/form-footer';
import { api } from '@/lib/api';
import { reportFormError } from '@/lib/errors';
import { formatCalendarDate } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import {
  BranchField,
  ScopeFields,
  scopeIds,
  scopeMissingMessage,
  toScopeDraft,
} from './scope-fields';

const FIELDS = ['startDate', 'endDate', 'reason', 'categoryId', 'productId', 'branchId'] as const;

/** Adds dates on which nothing, or one category or product, can be rented. */
export function BlackoutForm({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [scope, setScope] = useState(() => toScopeDraft());
  const [scopeError, setScopeError] = useState<string>();

  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof blackoutSchema>, unknown, BlackoutInput>({
    resolver: zodResolver(blackoutSchema),
    defaultValues: {
      startDate: '',
      endDate: '',
      reason: '',
      categoryId: null,
      productId: null,
      branchId: null,
    },
  });
  const branchId = useWatch({ control, name: 'branchId' });

  const onSubmit = handleSubmit(async (values) => {
    const ids = scopeIds(scope);
    if (!ids) {
      setScopeError(scopeMissingMessage(scope));
      return;
    }
    try {
      const saved = await api.rentalRules.blackouts.create({ ...values, ...ids });
      toast({
        title: 'Blackout dates added',
        description:
          saved.startDate === saved.endDate
            ? formatCalendarDate(saved.startDate)
            : `${formatCalendarDate(saved.startDate)} to ${formatCalendarDate(saved.endDate)}`,
      });
      onDone();
      await queryClient.invalidateQueries({ queryKey: queryKeys.pricing.blackouts });
    } catch (error) {
      reportFormError(error, setError, { fields: FIELDS });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field
          label="First day"
          error={
            errors.startDate &&
            (errors.startDate.type === 'server' ? errors.startDate.message : 'Enter the first day')
          }
        >
          {(props) => <Input type="date" {...props} {...register('startDate')} />}
        </Field>
        <Field
          label="Last day"
          hint="The same as the first day for a single date."
          error={
            errors.endDate &&
            (errors.endDate.type === 'custom' || errors.endDate.type === 'server'
              ? errors.endDate.message
              : 'Enter the last day')
          }
        >
          {(props) => <Input type="date" {...props} {...register('endDate')} />}
        </Field>
      </div>
      <Field
        label="Reason (optional)"
        hint="For example a stocktake or a private event."
        error={errors.reason?.message}
      >
        {(props) => <Input autoComplete="off" maxLength={200} {...props} {...register('reason')} />}
      </Field>
      <ScopeFields
        value={scope}
        allLabel="Everything"
        error={scopeError ?? errors.productId?.message ?? errors.categoryId?.message}
        onChange={(next) => {
          setScope(next);
          setScopeError(undefined);
        }}
      />
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <BranchField
          value={branchId ?? ''}
          error={errors.branchId?.message}
          onChange={(value) => setValue('branchId', value || null, { shouldDirty: true })}
        />
      </div>
      <FormFooter pending={isSubmitting} onCancel={onDone}>
        Add blackout dates
      </FormFooter>
    </form>
  );
}
