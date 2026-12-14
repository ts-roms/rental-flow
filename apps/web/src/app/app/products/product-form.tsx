'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  INVENTORY_MODEL_LABELS,
  INVENTORY_MODELS,
  type InventoryModel,
  type ProductDetail,
} from '@rentflow/types';
import { Alert, Button, Field, Input, Select, Skeleton, Textarea, useToast } from '@rentflow/ui';
import { productSchema, type ProductInput } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, type FormEvent } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import type { z } from 'zod';
import { AttributeFields } from '@/components/catalog/attribute-fields';
import { useAttributeDraft } from '@/components/catalog/use-attribute-draft';
import { SubmitButton } from '@/components/submit-button';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage, reportFormError } from '@/lib/errors';
import { asTextOrNull } from '@/lib/form';
import { useCategories, useCategory } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';
import { categoryOptions } from './category-options';

interface ProductFormProps {
  /** The product being edited. Leave out to create one. */
  product?: ProductDetail;
  readOnly?: boolean;
  /**
   * Set when the form is shown inside another screen (a dialog) to create a
   * product without leaving it: the tracking is fixed to what that screen
   * needs, and the new product is handed back instead of being opened.
   */
  embedded?: {
    inventoryModel: InventoryModel;
    onCreated: (product: ProductDetail) => void;
    onCancel: () => void;
  };
}

const FIELDS = [
  'categoryId',
  'name',
  'sku',
  'description',
  'inventoryModel',
  'replacementValue',
] as const;

const NO_DEFINITIONS = [] as const;

export function ProductForm({ product, readOnly = false, embedded }: ProductFormProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { session } = useAuth();
  const categories = useCategories();
  // The API refuses a change of tracking once stock exists; the form says so up front.
  const modelLocked = Boolean(product && product.stock.total > 0);

  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof productSchema>, unknown, ProductInput>({
    resolver: zodResolver(productSchema),
    defaultValues: {
      categoryId: product?.category.id ?? '',
      name: product?.name ?? '',
      sku: product?.sku ?? '',
      description: product?.description ?? '',
      inventoryModel: product?.inventoryModel ?? embedded?.inventoryModel ?? 'SERIALIZED',
      replacementValue: product?.replacementValue ?? null,
    },
  });

  const categoryId = useWatch({ control, name: 'categoryId' });
  const category = useCategory(categoryId || undefined);
  const definitions = useMemo(
    () =>
      category.data
        ? [...category.data.inheritedAttributes, ...category.data.attributes]
        : // Until the category arrives, an existing product shows the fields it was loaded with.
          categoryId === product?.category.id
          ? product.attributeDefinitions
          : NO_DEFINITIONS,
    [category.data, categoryId, product],
  );
  const attributes = useAttributeDraft(definitions, 'PRODUCT', product?.attributes ?? {});
  const options = categoryOptions(categories.data ?? [], {
    activeOnly: true,
    keep: product?.category.id,
  });
  const fixedModel = modelLocked && product ? product.inventoryModel : embedded?.inventoryModel;

  const save = handleSubmit(
    async (values) => {
      const checked = attributes.validate();
      if (!checked) return;
      const body = { ...values, attributes: checked };
      try {
        if (product) {
          const saved = await api.products.update(product.id, body);
          queryClient.setQueryData(queryKeys.catalog.product(saved.id), saved);
          reset(values);
          toast({ title: 'Product updated', description: saved.name });
        } else {
          const saved = await api.products.create(body);
          queryClient.setQueryData(queryKeys.catalog.product(saved.id), saved);
          toast({ title: 'Product created', description: saved.name });
          if (embedded) embedded.onCreated(saved);
          else router.push(`/app/products/${saved.id}`);
        }
        await queryClient.invalidateQueries({ queryKey: queryKeys.catalog.all });
      } catch (error) {
        attributes.applyServerErrors(error);
        reportFormError(error, setError, { fields: FIELDS });
      }
    },
    // Attribute problems are shown together with the other fields' problems.
    () => void attributes.validate(),
  );
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    // Inside a dialog this form sits within another screen's form in React's
    // tree; its submit must not reach that one.
    if (embedded) event.stopPropagation();
    void save(event);
  };

  if (categories.isSuccess && options.length === 0) {
    return (
      <Alert variant="info" title="Create a category first">
        Every product belongs to a category, which decides the details it records.{' '}
        <TextLink href="/app/categories">Go to categories</TextLink>
      </Alert>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="@container">
      <fieldset disabled={readOnly} className="flex min-w-0 flex-col gap-4">
        {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
        {categories.isError && (
          <Alert variant="danger" title="We could not load the categories">
            {errorMessage(categories.error)}
          </Alert>
        )}
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field label="Name" error={errors.name?.message}>
            {(props) => (
              <Input autoComplete="off" maxLength={120} {...props} {...register('name')} />
            )}
          </Field>
          <Field
            label="Category"
            error={
              errors.categoryId &&
              (errors.categoryId.type === 'server' && errors.categoryId.message
                ? errors.categoryId.message
                : 'Choose a category')
            }
          >
            {(props) => (
              <Select
                // Options that arrive after the first render must not leave the saved category unselected.
                key={options.length}
                {...props}
                {...register('categoryId', {
                  onChange: (event: { target: { value: string } }) => {
                    // A new product takes its tracking from the category; an existing one keeps its own.
                    const chosen = categories.data?.find((item) => item.id === event.target.value);
                    if (chosen && !product && !embedded) {
                      setValue('inventoryModel', chosen.inventoryModel);
                    }
                  },
                })}
              >
                <option value="">Choose…</option>
                {options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <div className="grid items-start gap-4 @md:grid-cols-2 @3xl:grid-cols-3">
          <Field
            label="SKU"
            hint="Optional. Unique across products and variants."
            error={errors.sku?.message}
          >
            {(props) => <Input autoComplete="off" maxLength={60} {...props} {...register('sku')} />}
          </Field>
          <Field
            label="How it is tracked"
            hint={
              embedded
                ? 'Fixed: this is the kind of product you are adding here.'
                : modelLocked
                  ? 'Fixed while the product has stock, assets, or resources.'
                  : 'Individually tracked items, counted stock, or time slots.'
            }
            error={errors.inventoryModel?.message}
          >
            {(props) =>
              fixedModel ? (
                // Not registered: the value stays in the form and is sent unchanged.
                <Select {...props} disabled value={fixedModel} onChange={() => undefined}>
                  <option value={fixedModel}>{INVENTORY_MODEL_LABELS[fixedModel]}</option>
                </Select>
              ) : (
                <Select {...props} {...register('inventoryModel')}>
                  {INVENTORY_MODELS.map((model) => (
                    <option key={model} value={model}>
                      {INVENTORY_MODEL_LABELS[model]}
                    </option>
                  ))}
                </Select>
              )
            }
          </Field>
          <Field
            label={`Replacement value${session?.tenant ? ` (${session.tenant.currency})` : ''}`}
            hint="What a lost or destroyed unit costs to replace."
            error={errors.replacementValue?.message}
          >
            {(props) => (
              <Input
                inputMode="decimal"
                autoComplete="off"
                placeholder="0.00"
                {...props}
                {...register('replacementValue', { setValueAs: asTextOrNull })}
              />
            )}
          </Field>
        </div>
        <Field label="Description" error={errors.description?.message}>
          {(props) => (
            <Textarea rows={3} maxLength={5000} {...props} {...register('description')} />
          )}
        </Field>

        {categoryId && (
          <section className="flex flex-col gap-3 border-t border-border pt-4">
            <h3 className="text-sm font-semibold">Category details</h3>
            {category.isPending && definitions.length === 0 ? (
              <div
                role="status"
                aria-label="Loading the category's fields"
                className="grid gap-4 sm:grid-cols-2"
              >
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
            ) : category.isError && definitions.length === 0 ? (
              <Alert variant="danger" title="We could not load this category's fields">
                {errorMessage(category.error)}
              </Alert>
            ) : attributes.definitions.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                This category records no extra details for products.
              </p>
            ) : (
              <AttributeFields draft={attributes} disabled={readOnly || isSubmitting} />
            )}
          </section>
        )}

        {!readOnly && (
          <div className="flex justify-end gap-2">
            {embedded ? (
              <Button variant="outline" onClick={embedded.onCancel} disabled={isSubmitting}>
                Cancel
              </Button>
            ) : (
              !product && (
                <Button asChild variant="outline">
                  <Link href="/app/products">Cancel</Link>
                </Button>
              )
            )}
            <SubmitButton
              pending={isSubmitting}
              disabled={Boolean(categoryId) && category.isPending}
            >
              {product ? 'Save changes' : 'Create product'}
            </SubmitButton>
          </div>
        )}
      </fieldset>
    </form>
  );
}
