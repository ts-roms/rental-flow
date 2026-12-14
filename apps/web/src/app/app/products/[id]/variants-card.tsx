'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { ProductDetail, VariantInfo } from '@rentflow/types';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Dialog,
  EmptyState,
  Field,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast,
} from '@rentflow/ui';
import { variantSchema, type VariantInput } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { Layers, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { CardIconTile } from '@/components/icon-card-header';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { FormFooter } from '@/components/inventory/form-footer';
import { api } from '@/lib/api';
import { numberFieldMessage, reportFormError } from '@/lib/errors';
import { asNumber } from '@/lib/form';
import { queryKeys } from '@/lib/query-keys';

type Panel = { mode: 'create' } | { mode: 'edit'; variant: VariantInfo };

function VariantForm({
  product,
  variant,
  onDone,
}: {
  product: ProductDetail;
  variant?: VariantInfo;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const baseId = useId();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof variantSchema>, unknown, VariantInput>({
    resolver: zodResolver(variantSchema),
    defaultValues: {
      name: variant?.name ?? '',
      sku: variant?.sku ?? '',
      barcode: variant?.barcode ?? '',
      isActive: variant?.isActive ?? true,
      sortOrder: variant?.sortOrder ?? 0,
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = variant
        ? await api.products.variants.update(product.id, variant.id, values)
        : await api.products.variants.create(product.id, values);
      toast({ title: variant ? 'Variant updated' : 'Variant added', description: values.name });
      queryClient.setQueryData(queryKeys.catalog.product(saved.id), saved);
      onDone();
      await queryClient.invalidateQueries({ queryKey: queryKeys.catalog.all });
    } catch (error) {
      reportFormError(error, setError, {
        fields: ['name', 'sku', 'barcode', 'isActive', 'sortOrder'],
      });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <Field label="Name" hint="For example a size or a colour." error={errors.name?.message}>
        {(props) => <Input autoComplete="off" maxLength={80} {...props} {...register('name')} />}
      </Field>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label="SKU" error={errors.sku?.message}>
          {(props) => <Input autoComplete="off" maxLength={60} {...props} {...register('sku')} />}
        </Field>
        <Field label="Barcode" error={errors.barcode?.message}>
          {(props) => (
            <Input autoComplete="off" maxLength={80} {...props} {...register('barcode')} />
          )}
        </Field>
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
      <div className="flex items-start gap-3">
        <Checkbox
          id={`${baseId}-active`}
          className="mt-0.5"
          aria-describedby={`${baseId}-active-hint`}
          {...register('isActive')}
        />
        <div className="flex flex-col gap-0.5 text-sm">
          <label htmlFor={`${baseId}-active`} className="font-medium">
            Active
          </label>
          <span id={`${baseId}-active-hint`} className="text-muted-foreground">
            An inactive variant keeps its history but takes no new stock or assets.
          </span>
        </div>
      </div>
      <FormFooter pending={isSubmitting} onCancel={onDone}>
        {variant ? 'Save changes' : 'Add variant'}
      </FormFooter>
    </form>
  );
}

/** Sizes, colours, and other versions of one product. Resources have none. */
export function VariantsCard({
  product,
  canManage,
}: {
  product: ProductDetail;
  canManage: boolean;
}) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [deleting, setDeleting] = useState<VariantInfo | null>(null);

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start gap-3 space-y-0">
        <CardIconTile icon={Layers} />
        <div className="flex min-w-48 flex-1 flex-col gap-0.5">
          <CardTitle className="text-base leading-tight">Variants</CardTitle>
          <CardDescription>
            Versions of this product that are stocked separately. Once a product has variants, its
            stock and assets must name one.
          </CardDescription>
        </div>
        {canManage && (
          <Button variant="outline" size="sm" onClick={() => setPanel({ mode: 'create' })}>
            <Plus aria-hidden="true" />
            Add variant
          </Button>
        )}
      </CardHeader>
      {product.variants.length === 0 ? (
        <EmptyState icon={<Layers />} title="No variants" />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>SKU</TableHead>
              <TableHead>Barcode</TableHead>
              <TableHead>Status</TableHead>
              {canManage && <TableHead className="text-right">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {product.variants.map((variant) => (
              <TableRow key={variant.id}>
                <TableCell className="font-medium">{variant.name}</TableCell>
                <TableCell>
                  {variant.sku ? <code className="text-xs">{variant.sku}</code> : '—'}
                </TableCell>
                <TableCell>{variant.barcode ?? '—'}</TableCell>
                <TableCell>
                  {variant.isActive ? (
                    <Badge variant="success">Active</Badge>
                  ) : (
                    <Badge>Inactive</Badge>
                  )}
                </TableCell>
                {canManage && (
                  <TableCell>
                    <span className="flex justify-end gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`Edit ${variant.name}`}
                        onClick={() => setPanel({ mode: 'edit', variant })}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-destructive"
                        aria-label={`Delete ${variant.name}`}
                        onClick={() => setDeleting(variant)}
                      >
                        Delete
                      </Button>
                    </span>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Dialog
        open={panel !== null}
        onClose={() => setPanel(null)}
        title={panel?.mode === 'edit' ? `Edit ${panel.variant.name}` : 'Add variant'}
      >
        {panel && (
          <VariantForm
            product={product}
            variant={panel.mode === 'edit' ? panel.variant : undefined}
            onDone={() => setPanel(null)}
          />
        )}
      </Dialog>
      <ConfirmAction
        target={deleting}
        onClose={() => setDeleting(null)}
        title="Delete this variant?"
        description={(variant) =>
          `${variant.name} will be removed from ${product.name}. A variant with inventory history cannot be deleted; make it inactive instead.`
        }
        confirmLabel="Delete variant"
        action={(variant) => api.products.variants.remove(product.id, variant.id)}
        success={(variant) => ({ title: 'Variant deleted', description: variant.name })}
      />
    </Card>
  );
}
