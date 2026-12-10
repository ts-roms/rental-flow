'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { ResourceDetail } from '@rentflow/types';
import { Alert, Field, Input, Select, Textarea, useToast } from '@rentflow/ui';
import { createResourceSchema, type CreateResourceInput } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useForm, useWatch } from 'react-hook-form';
import type { z } from 'zod';
import { AttributeFields } from '@/components/catalog/attribute-fields';
import { useAttributeDraft } from '@/components/catalog/use-attribute-draft';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { numberFieldMessage, reportFormError } from '@/lib/errors';
import { asNumber } from '@/lib/form';
import { useProduct, useProductOptions } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';
import { FormFooter } from './form-footer';
import { useActiveBranches } from './use-active-branches';

interface ResourceFormProps {
  /** The resource being edited. Leave out to add one. */
  resource?: ResourceDetail;
  /** Fixes the product when adding from a product's page. */
  product?: { id: string; name: string };
  readOnly?: boolean;
  /** Closes the surrounding dialog. Leave out when the form sits on a page. */
  onDone?: () => void;
}

const FIELDS = ['productId', 'branchId', 'code', 'name', 'capacity', 'notes'] as const;
const NO_DEFINITIONS = [] as const;

export function ResourceForm({ resource, product, readOnly = false, onDone }: ResourceFormProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { branches, ready } = useActiveBranches();
  const fixedProduct = resource?.product ?? product;
  const products = useProductOptions('RESOURCE', { enabled: !fixedProduct });
  const selectable = products.data?.items.filter((item) => item.status !== 'ARCHIVED') ?? [];

  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof createResourceSchema>, unknown, CreateResourceInput>({
    // Editing sends the same fields without the product, so one schema serves both.
    resolver: zodResolver(createResourceSchema),
    defaultValues: {
      productId: fixedProduct?.id ?? '',
      branchId: resource?.branch.id ?? '',
      code: resource?.code ?? '',
      name: resource?.name ?? '',
      capacity: resource?.capacity ?? 1,
      notes: resource?.notes ?? '',
    },
  });
  const productId = useWatch({ control, name: 'productId' });
  // A new resource takes its fields from the product's category; an existing one brings its own.
  const chosen = useProduct(resource ? undefined : productId || undefined);
  const attributes = useAttributeDraft(
    resource?.attributeDefinitions ?? chosen.data?.assetAttributeDefinitions ?? NO_DEFINITIONS,
    'ASSET',
    resource?.attributes ?? {},
  );
  // The resource's own branch stays selectable even when it has been deactivated.
  const branchOptions =
    resource && !branches.some((branch) => branch.id === resource.branch.id)
      ? [resource.branch, ...branches]
      : branches;

  const onSubmit = handleSubmit(
    async ({ productId: chosenProductId, ...values }) => {
      const checked = attributes.validate();
      if (!checked) return;
      const body = { ...values, attributes: checked };
      try {
        if (resource) {
          const saved = await api.resources.update(resource.id, body);
          queryClient.setQueryData(queryKeys.catalog.resource(saved.id), saved);
          reset({ productId: chosenProductId, ...values });
          toast({ title: 'Resource updated', description: saved.name });
        } else {
          const saved = await api.resources.create({ productId: chosenProductId, ...body });
          queryClient.setQueryData(queryKeys.catalog.resource(saved.id), saved);
          toast({ title: 'Resource added', description: saved.name });
          router.push(`/app/resources/${saved.id}`);
        }
        onDone?.();
        await queryClient.invalidateQueries({ queryKey: queryKeys.catalog.all });
      } catch (error) {
        attributes.applyServerErrors(error);
        reportFormError(error, setError, { fields: FIELDS, codes: { CONFLICT: 'code' } });
      }
    },
    () => void attributes.validate(),
  );

  return (
    <form onSubmit={onSubmit} noValidate>
      <fieldset disabled={readOnly} className="flex min-w-0 flex-col gap-4">
        {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
        {!fixedProduct && (
          <Field
            label="Product"
            hint={
              products.isSuccess && selectable.length === 0
                ? 'No product is bookable by time yet. Create one first.'
                : 'Products that are bookable by time.'
            }
            error={errors.productId && 'Choose a product'}
          >
            {(props) => (
              <Select key={selectable.length} {...props} {...register('productId')}>
                <option value="">Choose…</option>
                {selectable.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <div className="grid items-start gap-4 sm:grid-cols-[10rem_1fr]">
          <Field
            label="Code"
            hint="Short and unique, for example COURT-1."
            error={errors.code?.message}
          >
            {(props) => (
              <Input
                autoComplete="off"
                maxLength={30}
                className="uppercase"
                {...props}
                {...register('code')}
              />
            )}
          </Field>
          <Field label="Name" error={errors.name?.message}>
            {(props) => (
              <Input autoComplete="off" maxLength={80} {...props} {...register('name')} />
            )}
          </Field>
        </div>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field
            label="Branch"
            hint={
              ready && branchOptions.length === 0 ? 'No branch is available to you.' : undefined
            }
            error={
              errors.branchId &&
              (errors.branchId.type === 'server' ? errors.branchId.message : 'Choose a branch')
            }
          >
            {(props) => (
              <Select key={branchOptions.length} {...props} {...register('branchId')}>
                <option value="">Choose…</option>
                {branchOptions.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label="Capacity"
            hint="How many people or bookings it takes at once."
            error={numberFieldMessage(errors.capacity)}
          >
            {(props) => (
              <Input
                type="number"
                min={1}
                step={1}
                {...props}
                {...register('capacity', { setValueAs: asNumber })}
              />
            )}
          </Field>
        </div>
        <AttributeFields draft={attributes} disabled={readOnly || isSubmitting} />
        <Field label="Notes" error={errors.notes?.message}>
          {(props) => <Textarea rows={2} maxLength={2000} {...props} {...register('notes')} />}
        </Field>
        {!readOnly &&
          (onDone ? (
            <FormFooter pending={isSubmitting} onCancel={onDone}>
              {resource ? 'Save changes' : 'Add resource'}
            </FormFooter>
          ) : (
            <div className="flex justify-end">
              <SubmitButton pending={isSubmitting}>
                {resource ? 'Save changes' : 'Add resource'}
              </SubmitButton>
            </div>
          ))}
      </fieldset>
    </form>
  );
}
