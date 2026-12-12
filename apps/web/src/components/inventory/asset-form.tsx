'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ASSET_CONDITIONS, type AssetDetail } from '@rentflow/types';
import { Alert, Button, Dialog, Field, Input, Select, Textarea, useToast } from '@rentflow/ui';
import { createAssetSchema, type CreateAssetInput } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import type { z } from 'zod';
import { AttributeFields } from '@/components/catalog/attribute-fields';
import { CONDITION_LABELS } from '@/components/catalog/labels';
import { useAttributeDraft } from '@/components/catalog/use-attribute-draft';
import { SubmitButton } from '@/components/submit-button';
import { ProductForm } from '@/app/app/products/product-form';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { reportFormError } from '@/lib/errors';
import { asTextOrNull } from '@/lib/form';
import { useProduct, useProductOptions } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';
import { useActiveBranches } from './use-active-branches';

interface AssetFormProps {
  /** The asset being edited. Leave out to register one. */
  asset?: AssetDetail;
  /** Preselects the product when registering from a product's page. */
  productId?: string;
  readOnly?: boolean;
}

const FIELDS = [
  'productId',
  'branchId',
  'condition',
  'assetTag',
  'serialNumber',
  'barcode',
  'variantId',
  'purchaseDate',
  'purchaseCost',
  'replacementValue',
  'notes',
] as const;
const NO_DEFINITIONS = [] as const;
/** The picker's last choice: opens the form for a new product instead of selecting one. */
const ADD_PRODUCT = '__add_product__';

export function AssetForm({
  asset,
  productId: initialProductId,
  readOnly = false,
}: AssetFormProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { session, can } = useAuth();
  const currency = session?.tenant ? ` (${session.tenant.currency})` : '';
  const { branches, ready } = useActiveBranches();
  const products = useProductOptions('SERIALIZED', { enabled: !asset });
  const selectable = products.data?.items.filter((item) => item.status !== 'ARCHIVED') ?? [];
  const canAddProduct = !asset && can('catalog.manage');
  const [addingProduct, setAddingProduct] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof createAssetSchema>, unknown, CreateAssetInput>({
    // Editing sends the same fields without product, branch, and condition, so one schema serves both.
    resolver: zodResolver(createAssetSchema),
    defaultValues: {
      productId: asset?.product.id ?? initialProductId ?? '',
      branchId: asset?.branch.id ?? '',
      condition: asset?.condition ?? 'GOOD',
      assetTag: asset?.assetTag ?? '',
      serialNumber: asset?.serialNumber ?? '',
      barcode: asset?.barcode ?? '',
      variantId: asset?.variant?.id ?? null,
      purchaseDate: asset?.purchaseDate ?? null,
      purchaseCost: asset?.purchaseCost ?? null,
      replacementValue: asset?.replacementValue ?? null,
      notes: asset?.notes ?? '',
    },
  });
  const productId = useWatch({ control, name: 'productId' });
  // The product supplies the variants and, for a new asset, the category's per-item fields.
  const product = useProduct(can('catalog.read') ? productId || undefined : undefined);
  const variants =
    product.data?.variants.filter(
      (variant) => variant.isActive || variant.id === asset?.variant?.id,
    ) ?? (asset?.variant ? [asset.variant] : []);
  const attributes = useAttributeDraft(
    asset?.attributeDefinitions ?? product.data?.assetAttributeDefinitions ?? NO_DEFINITIONS,
    'ASSET',
    asset?.attributes ?? {},
  );

  const onSubmit = handleSubmit(
    async (values) => {
      const checked = attributes.validate();
      if (!checked) return;
      try {
        if (asset) {
          const { productId: _product, branchId: _branch, condition: _condition, ...rest } = values;
          const saved = await api.assets.update(asset.id, { ...rest, attributes: checked });
          queryClient.setQueryData(queryKeys.catalog.asset(saved.id), saved);
          reset(values);
          toast({ title: 'Asset updated', description: saved.assetTag });
        } else {
          const saved = await api.assets.create({ ...values, attributes: checked });
          queryClient.setQueryData(queryKeys.catalog.asset(saved.id), saved);
          toast({ title: 'Asset registered', description: saved.assetTag });
          router.push(`/app/assets/${saved.id}`);
        }
        await queryClient.invalidateQueries({ queryKey: queryKeys.catalog.all });
      } catch (error) {
        attributes.applyServerErrors(error);
        reportFormError(error, setError, { fields: FIELDS, codes: { CONFLICT: 'assetTag' } });
      }
    },
    () => void attributes.validate(),
  );

  return (
    <>
      <form onSubmit={onSubmit} noValidate>
        <fieldset disabled={readOnly} className="flex min-w-0 flex-col gap-4">
          {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
          {!asset && (
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <Field
                label="Product"
                hint={
                  products.isSuccess && selectable.length === 0
                    ? canAddProduct
                      ? 'No product is tracked item by item yet. Choose "Add product" to create one.'
                      : 'No product is tracked item by item yet. Create one first.'
                    : 'Products tracked item by item.'
                }
                error={errors.productId && 'Choose a product'}
              >
                {(props) => (
                  <Select
                    key={selectable.length}
                    {...props}
                    {...register('productId', {
                      onChange: (event: { target: { value: string } }) => {
                        setValue('variantId', null);
                        if (event.target.value === ADD_PRODUCT) {
                          // Not a product: put the picker back and open the form.
                          setValue('productId', '');
                          setAddingProduct(true);
                        }
                      },
                    })}
                  >
                    <option value="">Choose…</option>
                    {selectable.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.sku ? `${item.name} (${item.sku})` : item.name}
                      </option>
                    ))}
                    {canAddProduct && <option value={ADD_PRODUCT}>+ Add product…</option>}
                  </Select>
                )}
              </Field>
              <Field
                label="Branch"
                hint={ready && branches.length === 0 ? 'No branch is available to you.' : undefined}
                error={
                  errors.branchId &&
                  (errors.branchId.type === 'server' ? errors.branchId.message : 'Choose a branch')
                }
              >
                {(props) => (
                  <Select key={branches.length} {...props} {...register('branchId')}>
                    <option value="">Choose…</option>
                    {branches.map((branch) => (
                      <option key={branch.id} value={branch.id}>
                        {branch.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
          )}
          <div className="grid items-start gap-4 sm:grid-cols-3">
            <Field
              label="Asset tag"
              hint="The label on the item. Unique in your business."
              error={errors.assetTag?.message}
            >
              {(props) => (
                <Input autoComplete="off" maxLength={60} {...props} {...register('assetTag')} />
              )}
            </Field>
            <Field label="Serial number" error={errors.serialNumber?.message}>
              {(props) => (
                <Input autoComplete="off" maxLength={80} {...props} {...register('serialNumber')} />
              )}
            </Field>
            <Field label="Barcode" error={errors.barcode?.message}>
              {(props) => (
                <Input autoComplete="off" maxLength={80} {...props} {...register('barcode')} />
              )}
            </Field>
          </div>
          <div className="grid items-start gap-4 sm:grid-cols-2">
            {variants.length > 0 && (
              <Field label="Variant" error={errors.variantId?.message}>
                {(props) => (
                  <Select
                    key={variants.length}
                    {...props}
                    {...register('variantId', {
                      setValueAs: (value: string | null) => (value ? value : null),
                    })}
                  >
                    <option value="">Choose…</option>
                    {variants.map((variant) => (
                      <option key={variant.id} value={variant.id}>
                        {variant.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
            {!asset && (
              <Field label="Condition" error={errors.condition?.message}>
                {(props) => (
                  <Select {...props} {...register('condition')}>
                    {ASSET_CONDITIONS.map((condition) => (
                      <option key={condition} value={condition}>
                        {CONDITION_LABELS[condition]}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
          </div>
          <div className="grid items-start gap-4 sm:grid-cols-3">
            <Field label="Purchase date" error={errors.purchaseDate?.message}>
              {(props) => (
                <Input
                  type="date"
                  {...props}
                  {...register('purchaseDate', { setValueAs: asTextOrNull })}
                />
              )}
            </Field>
            <Field label={`Purchase cost${currency}`} error={errors.purchaseCost?.message}>
              {(props) => (
                <Input
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0.00"
                  {...props}
                  {...register('purchaseCost', { setValueAs: asTextOrNull })}
                />
              )}
            </Field>
            <Field
              label={`Replacement value${currency}`}
              hint="Leave empty to use the product's."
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
          <AttributeFields draft={attributes} disabled={readOnly || isSubmitting} />
          <Field label="Notes" error={errors.notes?.message}>
            {(props) => <Textarea rows={2} maxLength={2000} {...props} {...register('notes')} />}
          </Field>
          {!readOnly && (
            <div className="flex justify-end gap-2">
              {!asset && (
                <Button asChild variant="outline">
                  <Link href="/app/assets">Cancel</Link>
                </Button>
              )}
              <SubmitButton
                pending={isSubmitting}
                disabled={!asset && Boolean(productId) && product.isPending && product.isFetching}
              >
                {asset ? 'Save changes' : 'Register asset'}
              </SubmitButton>
            </div>
          )}
        </fieldset>
      </form>
      {/* Outside the form above: a form may not sit inside another. */}
      {canAddProduct && (
        <Dialog
          open={addingProduct}
          onClose={() => setAddingProduct(false)}
          size="lg"
          title="Add product"
          description="A product tracked item by item. It is chosen here as soon as it is created."
        >
          {addingProduct && (
            <ProductForm
              embedded={{
                inventoryModel: 'SERIALIZED',
                onCancel: () => setAddingProduct(false),
                onCreated: (created) => {
                  // The list of products is reloaded by the product form; the picker
                  // shows the new one as soon as it arrives.
                  setValue('productId', created.id, { shouldValidate: true });
                  setValue('variantId', null);
                  setAddingProduct(false);
                },
              }}
            />
          )}
        </Dialog>
      )}
    </>
  );
}
