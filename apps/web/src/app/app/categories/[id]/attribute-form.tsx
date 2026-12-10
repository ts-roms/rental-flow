'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  ATTRIBUTE_DATA_TYPES,
  ATTRIBUTE_SCOPES,
  type AttributeDefinition,
  type CategoryDetail,
} from '@rentflow/types';
import { Alert, Button, Checkbox, Field, Input, Select, useToast } from '@rentflow/ui';
import {
  attributeKeyFromLabel,
  createAttributeSchema,
  type CreateAttributeInput,
} from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useId } from 'react';
import { useController, useForm, useWatch } from 'react-hook-form';
import type { z } from 'zod';
import { DATA_TYPE_LABELS, SCOPE_LABELS } from '@/components/catalog/labels';
import { StringListInput } from '@/components/catalog/string-list-input';
import { Detail, DetailList } from '@/components/detail-list';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { numberFieldMessage, reportFormError } from '@/lib/errors';
import { asNumber } from '@/lib/form';
import { queryKeys } from '@/lib/query-keys';

interface AttributeFormProps {
  category: CategoryDetail;
  /** The attribute being edited. Leave out to add one. */
  attribute?: AttributeDefinition;
  onDone: () => void;
}

const FIELDS = [
  'label',
  'dataType',
  'scope',
  'isRequired',
  'options',
  'validation.min',
  'validation.max',
  'validation.maxLength',
  'unit',
  'helpText',
  'sortOrder',
] as const;

const SCOPE_HINTS = {
  PRODUCT: 'The same for every unit of a product, such as make and model.',
  ASSET: 'Differs per physical item or resource, such as a plate number.',
  BOOKING: 'Asked when a booking is made.',
} as const;

export function AttributeForm({ category, attribute, onDone }: AttributeFormProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const baseId = useId();

  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof createAttributeSchema>, unknown, CreateAttributeInput>({
    // Editing sends the same fields; the key is never entered here, so one schema serves both.
    resolver: zodResolver(createAttributeSchema),
    defaultValues: {
      label: attribute?.label ?? '',
      dataType: attribute?.dataType ?? 'TEXT',
      scope: attribute?.scope ?? 'PRODUCT',
      isRequired: attribute?.isRequired ?? false,
      options: attribute?.options ?? [],
      validation: attribute?.validation ?? {},
      unit: attribute?.unit ?? '',
      helpText: attribute?.helpText ?? '',
      sortOrder: attribute?.sortOrder ?? 0,
    },
  });
  const { field: options } = useController({ control, name: 'options' });
  const [dataType, scope, label] = useWatch({ control, name: ['dataType', 'scope', 'label'] });
  const choice = dataType === 'SELECT' || dataType === 'MULTI_SELECT';

  const onSubmit = handleSubmit(async ({ key: _key, ...values }) => {
    try {
      const saved = attribute
        ? await api.categories.attributes.update(category.id, attribute.id, values)
        : await api.categories.attributes.create(category.id, values);
      toast({
        title: attribute ? 'Attribute updated' : 'Attribute added',
        description: values.label,
      });
      queryClient.setQueryData(queryKeys.catalog.category(category.id), saved);
      onDone();
      await queryClient.invalidateQueries({ queryKey: queryKeys.catalog.all });
    } catch (error) {
      reportFormError(error, setError, { fields: FIELDS, codes: { CONFLICT: 'label' } });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <Field
        label="Label"
        hint={
          attribute ? (
            <>
              Key: <code>{attribute.key}</code> (fixed)
            </>
          ) : label?.trim() ? (
            <>
              Key: <code>{attributeKeyFromLabel(label)}</code>. It is used in CSV files and cannot
              change later.
            </>
          ) : (
            'A key is derived from the label. It is used in CSV files and cannot change later.'
          )
        }
        error={errors.label?.message}
      >
        {(props) => <Input autoComplete="off" maxLength={60} {...props} {...register('label')} />}
      </Field>

      {attribute ? (
        <div>
          <DetailList>
            <Detail label="Type">{DATA_TYPE_LABELS[attribute.dataType]}</Detail>
            <Detail label="Recorded on">{SCOPE_LABELS[attribute.scope]}</Detail>
          </DetailList>
          <p className="text-xs text-muted-foreground">
            The type and where it is recorded are fixed, because stored values depend on them.
          </p>
        </div>
      ) : (
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field label="Type" error={errors.dataType?.message}>
            {(props) => (
              <Select
                {...props}
                {...register('dataType', {
                  // Options and limits belong to one type; they do not carry over to another.
                  onChange: () => {
                    setValue('options', []);
                    setValue('validation', {});
                  },
                })}
              >
                {ATTRIBUTE_DATA_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {DATA_TYPE_LABELS[type]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label="Recorded on"
            hint={scope ? SCOPE_HINTS[scope] : undefined}
            error={errors.scope?.message}
          >
            {(props) => (
              <Select {...props} {...register('scope')}>
                {ATTRIBUTE_SCOPES.map((value) => (
                  <option key={value} value={value}>
                    {SCOPE_LABELS[value]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
      )}

      {choice && (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium leading-none">Options</span>
          <StringListInput
            itemLabel="option"
            value={options.value ?? []}
            onChange={options.onChange}
            maxLength={80}
            disabled={isSubmitting}
            error={errors.options?.message}
          />
          {attribute && (
            <span className="text-xs text-muted-foreground">
              Removing an option does not change records that already use it.
            </span>
          )}
        </div>
      )}
      {dataType === 'NUMBER' && (
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field
            label="Smallest value"
            error={numberFieldMessage(errors.validation?.min, 'Enter a number')}
          >
            {(props) => (
              <Input
                type="number"
                step="any"
                {...props}
                {...register('validation.min', { setValueAs: asNumber })}
              />
            )}
          </Field>
          <Field
            label="Largest value"
            error={numberFieldMessage(errors.validation?.max, 'Enter a number')}
          >
            {(props) => (
              <Input
                type="number"
                step="any"
                {...props}
                {...register('validation.max', { setValueAs: asNumber })}
              />
            )}
          </Field>
        </div>
      )}
      {dataType === 'TEXT' && (
        <Field
          label="Longest text"
          hint="In characters. Leave empty for no limit of your own."
          error={numberFieldMessage(errors.validation?.maxLength)}
          className="sm:max-w-48"
        >
          {(props) => (
            <Input
              type="number"
              min={1}
              max={2000}
              {...props}
              {...register('validation.maxLength', { setValueAs: asNumber })}
            />
          )}
        </Field>
      )}

      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field
          label="Unit"
          hint="Shown after the value, for example km or kg."
          error={errors.unit?.message}
        >
          {(props) => <Input autoComplete="off" maxLength={20} {...props} {...register('unit')} />}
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
              max={10000}
              {...props}
              {...register('sortOrder', { setValueAs: asNumber })}
            />
          )}
        </Field>
      </div>
      <Field
        label="Help text"
        hint="Shown under the field when it is filled in."
        error={errors.helpText?.message}
      >
        {(props) => (
          <Input autoComplete="off" maxLength={200} {...props} {...register('helpText')} />
        )}
      </Field>
      <div className="flex items-center gap-3">
        <Checkbox id={`${baseId}-required`} {...register('isRequired')} />
        <label htmlFor={`${baseId}-required`} className="text-sm font-medium">
          Required
        </label>
      </div>

      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <SubmitButton pending={isSubmitting}>
          {attribute ? 'Save changes' : 'Add attribute'}
        </SubmitButton>
      </div>
    </form>
  );
}
