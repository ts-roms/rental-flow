'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { DiscountCodeInfo } from '@rentflow/types';
import { Alert, Checkbox, Field, Input, Select, useToast } from '@rentflow/ui';
import { discountCodeSchema, type DiscountCodeInput } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useId } from 'react';
import { useController, useForm, useWatch, type Control } from 'react-hook-form';
import type { z } from 'zod';
import { FormFooter } from '@/components/inventory/form-footer';
import { api } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { numberFieldMessage, reportFormError } from '@/lib/errors';
import { asNumberOrNull, asTextOrNull } from '@/lib/form';
import { localInputToIso, toLocalInputValue } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

type Values = z.input<typeof discountCodeSchema>;

const FIELDS = [
  'code',
  'description',
  'type',
  'value',
  'minSubtotal',
  'maxUses',
  'validFrom',
  'validTo',
] as const;

/** A moment kept as an ISO timestamp and edited in the viewer's own time. Empty means open-ended. */
function MomentField({
  control,
  name,
  label,
  hint,
}: {
  control: Control<Values, unknown, DiscountCodeInput>;
  name: 'validFrom' | 'validTo';
  label: string;
  hint: string;
}) {
  const { field, fieldState } = useController({ control, name });
  return (
    <Field label={label} hint={hint} error={fieldState.error?.message}>
      {(props) => (
        <Input
          type="datetime-local"
          {...props}
          ref={field.ref}
          onBlur={field.onBlur}
          value={field.value ? toLocalInputValue(new Date(field.value)) : ''}
          onChange={(event) =>
            field.onChange(event.target.value ? localInputToIso(event.target.value) : null)
          }
        />
      )}
    </Field>
  );
}

interface DiscountCodeFormProps {
  /** The code being edited. Leave out to add one. */
  discountCode?: DiscountCodeInfo;
  onDone: () => void;
}

export function DiscountCodeForm({ discountCode, onDone }: DiscountCodeFormProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const baseId = useId();
  const currency = useSession().tenant?.currency ?? '';
  const money = currency ? ` (${currency})` : '';

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values, unknown, DiscountCodeInput>({
    resolver: zodResolver(discountCodeSchema),
    defaultValues: {
      code: discountCode?.code ?? '',
      description: discountCode?.description ?? '',
      type: discountCode?.type ?? 'PERCENT',
      value: discountCode?.value ?? '',
      minSubtotal: discountCode?.minSubtotal ?? null,
      maxUses: discountCode?.maxUses ?? null,
      validFrom: discountCode?.validFrom ?? null,
      validTo: discountCode?.validTo ?? null,
      isActive: discountCode?.isActive ?? true,
    },
  });
  const type = useWatch({ control, name: 'type' });

  const onSubmit = handleSubmit(async (values) => {
    try {
      if (discountCode) await api.pricing.discountCodes.update(discountCode.id, values);
      else await api.pricing.discountCodes.create(values);
      toast({
        title: discountCode ? 'Discount code updated' : 'Discount code added',
        description: values.code,
      });
      onDone();
      await queryClient.invalidateQueries({ queryKey: queryKeys.pricing.discountCodes });
    } catch (error) {
      // A conflict means another code already has this name.
      reportFormError(error, setError, { fields: FIELDS, codes: { CONFLICT: 'code' } });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <Field
        label="Code"
        hint="What the customer enters. Letters, digits, hyphens, and underscores; saved in capitals."
        error={errors.code?.message}
      >
        {(props) => (
          <Input
            autoComplete="off"
            autoCapitalize="characters"
            maxLength={32}
            className="uppercase"
            {...props}
            {...register('code')}
          />
        )}
      </Field>
      <Field label="Description (optional)" error={errors.description?.message}>
        {(props) => (
          <Input autoComplete="off" maxLength={300} {...props} {...register('description')} />
        )}
      </Field>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label="Takes off" error={errors.type?.message}>
          {(props) => (
            <Select {...props} {...register('type')}>
              <option value="PERCENT">A percentage of the rental charge</option>
              <option value="FIXED">A fixed amount</option>
            </Select>
          )}
        </Field>
        <Field
          label={type === 'PERCENT' ? 'Percent (%)' : `Amount${money}`}
          error={errors.value?.message}
        >
          {(props) => (
            <Input
              autoComplete="off"
              inputMode="decimal"
              maxLength={12}
              {...props}
              {...register('value')}
            />
          )}
        </Field>
        <Field
          label={`Smallest rental charge${money}`}
          hint="The rental charge must reach this for the code to work. Leave empty for no minimum."
          error={errors.minSubtotal?.message}
        >
          {(props) => (
            <Input
              autoComplete="off"
              inputMode="decimal"
              maxLength={12}
              {...props}
              {...register('minSubtotal', { setValueAs: asTextOrNull })}
            />
          )}
        </Field>
        <Field
          label="Most times it can be used"
          hint={
            discountCode
              ? `Used ${discountCode.usedCount.toLocaleString()} ${discountCode.usedCount === 1 ? 'time' : 'times'} so far. Leave empty for no limit.`
              : 'Leave empty for no limit.'
          }
          error={numberFieldMessage(errors.maxUses)}
        >
          {(props) => (
            <Input
              type="number"
              min={1}
              step={1}
              {...props}
              {...register('maxUses', { setValueAs: asNumberOrNull })}
            />
          )}
        </Field>
        <MomentField
          control={control}
          name="validFrom"
          label="Valid from"
          hint="In your own local time. Leave empty to start now."
        />
        <MomentField
          control={control}
          name="validTo"
          label="Valid until"
          hint="Leave empty for no end."
        />
      </div>
      <div className="flex items-center gap-3">
        <Checkbox id={`${baseId}-active`} {...register('isActive')} />
        <label htmlFor={`${baseId}-active`} className="text-sm font-medium">
          Active
        </label>
      </div>
      <FormFooter pending={isSubmitting} onCancel={onDone}>
        {discountCode ? 'Save changes' : 'Add code'}
      </FormFooter>
    </form>
  );
}
