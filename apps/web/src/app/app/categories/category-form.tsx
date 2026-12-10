'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { INVENTORY_MODEL_LABELS, INVENTORY_MODELS, type CategoryInfo } from '@rentflow/types';
import { Alert, Button, Checkbox, Field, Input, Select, Textarea, useToast } from '@rentflow/ui';
import { categorySchema, type CategoryInput } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useId } from 'react';
import { useController, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { StringListInput } from '@/components/catalog/string-list-input';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { numberFieldMessage, reportFormError } from '@/lib/errors';
import { asNumber } from '@/lib/form';
import { queryKeys } from '@/lib/query-keys';

interface CategoryFormProps {
  /** The category being edited. Leave out to create one. */
  category?: CategoryInfo;
  /** Every category, from which the possible parents are taken. */
  categories: readonly CategoryInfo[];
  /** Shows the fields without letting them be changed. */
  readOnly?: boolean;
  /** Closes the surrounding dialog. Leave out when the form sits on a page. */
  onCancel?: () => void;
  onSaved?: () => void;
}

const FIELDS = [
  'name',
  'description',
  'parentId',
  'inventoryModel',
  'inspectionRequired',
  'requiredDocuments',
  'sortOrder',
] as const;

export function CategoryForm({
  category,
  categories,
  readOnly = false,
  onCancel,
  onSaved,
}: CategoryFormProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const baseId = useId();
  // Subcategories go one level deep, so only top-level categories can be parents.
  const parents = categories.filter(
    (other) =>
      other.parentId === null &&
      other.id !== category?.id &&
      (other.status === 'ACTIVE' || other.id === category?.parentId),
  );

  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<z.input<typeof categorySchema>, unknown, CategoryInput>({
    resolver: zodResolver(categorySchema),
    defaultValues: {
      name: category?.name ?? '',
      description: category?.description ?? '',
      parentId: category?.parentId ?? null,
      inventoryModel: category?.inventoryModel ?? 'SERIALIZED',
      inspectionRequired: category?.settings.inspectionRequired ?? false,
      requiredDocuments: category?.settings.requiredDocuments ?? [],
      sortOrder: category?.sortOrder ?? 0,
    },
  });
  const { field: documents } = useController({ control, name: 'requiredDocuments' });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = category
        ? await api.categories.update(category.id, values)
        : await api.categories.create(values);
      toast({ title: category ? 'Category updated' : 'Category created', description: saved.name });
      if (category) {
        queryClient.setQueryData(queryKeys.catalog.category(saved.id), saved);
        reset(values);
      }
      onSaved?.();
      await queryClient.invalidateQueries({ queryKey: queryKeys.catalog.all });
    } catch (error) {
      reportFormError(error, setError, { fields: FIELDS, codes: { CONFLICT: 'name' } });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <fieldset disabled={readOnly} className="flex min-w-0 flex-col gap-4">
        {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
        <Field label="Name" error={errors.name?.message}>
          {(props) => <Input autoComplete="off" maxLength={80} {...props} {...register('name')} />}
        </Field>
        <Field label="Description" error={errors.description?.message}>
          {(props) => <Textarea rows={2} maxLength={500} {...props} {...register('description')} />}
        </Field>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field
            label="Parent category"
            hint="A subcategory also carries its parent's attributes."
            error={errors.parentId?.message}
          >
            {(props) => (
              <Select
                {...props}
                {...register('parentId', {
                  setValueAs: (value: string | null) => (value ? value : null),
                })}
              >
                <option value="">None (top level)</option>
                {parents.map((parent) => (
                  <option key={parent.id} value={parent.id}>
                    {parent.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label="How items are tracked"
            hint="The default for new products in this category."
            error={errors.inventoryModel?.message}
          >
            {(props) => (
              <Select {...props} {...register('inventoryModel')}>
                {INVENTORY_MODELS.map((model) => (
                  <option key={model} value={model}>
                    {INVENTORY_MODEL_LABELS[model]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <div className="flex items-start gap-3">
          <Checkbox
            id={`${baseId}-inspection`}
            className="mt-0.5"
            aria-describedby={`${baseId}-inspection-hint`}
            {...register('inspectionRequired')}
          />
          <div className="flex flex-col gap-0.5 text-sm">
            <label htmlFor={`${baseId}-inspection`} className="font-medium">
              Inspection required
            </label>
            <span id={`${baseId}-inspection-hint`} className="text-muted-foreground">
              Items are inspected when they go out and when they come back.
            </span>
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium leading-none">Required documents</span>
          <span className="text-xs text-muted-foreground">
            What a customer must present, for example a driver&apos;s licence.
          </span>
          <StringListInput
            itemLabel="document"
            value={documents.value ?? []}
            onChange={documents.onChange}
            maxLength={80}
            disabled={readOnly || isSubmitting}
            error={errors.requiredDocuments?.message}
          />
        </div>
        <Field
          label="Sort order"
          hint="Lower numbers are listed first."
          error={numberFieldMessage(errors.sortOrder)}
          className="sm:max-w-40"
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
        {!readOnly && (
          <div className="flex justify-end gap-2">
            {onCancel && (
              <Button variant="outline" onClick={onCancel} disabled={isSubmitting}>
                Cancel
              </Button>
            )}
            <SubmitButton pending={isSubmitting} disabled={Boolean(category) && !isDirty}>
              {category ? 'Save changes' : 'Create category'}
            </SubmitButton>
          </div>
        )}
      </fieldset>
    </form>
  );
}
