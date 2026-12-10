'use client';

import { INVENTORY_MODEL_LABELS, type ProductDetail, type ProductStatus } from '@rentflow/types';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Spinner,
  useToast,
} from '@rentflow/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { PRODUCT_STATUS, StatusBadge } from '@/components/catalog/labels';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { ProductPicturesCard } from '@/components/storefront-admin/product-pictures-card';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { useProduct } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';
import { ProductForm } from '../product-form';
import { LinksCard } from './links-card';
import { RatesCard } from './rates-card';
import { RentalRulesCard } from './rental-rules-card';
import { StockCard } from './stock-card';
import { VariantsCard } from './variants-card';

const PARENTS = [{ href: '/app/products', label: 'Products' }];

interface StatusAction {
  to: ProductStatus;
  label: string;
  done: string;
  primary?: boolean;
}

/**
 * The moves offered from each status. Restoring returns a product to draft,
 * so it is reviewed before it is offered for rent again.
 */
const STATUS_ACTIONS: Record<ProductStatus, readonly StatusAction[]> = {
  DRAFT: [
    { to: 'ACTIVE', label: 'Publish', done: 'Product published', primary: true },
    { to: 'ARCHIVED', label: 'Archive', done: 'Product archived' },
  ],
  ACTIVE: [
    { to: 'DRAFT', label: 'Back to draft', done: 'Product moved back to draft' },
    { to: 'ARCHIVED', label: 'Archive', done: 'Product archived' },
  ],
  ARCHIVED: [{ to: 'DRAFT', label: 'Restore', done: 'Product restored as a draft' }],
};

function ProductView({ product }: { product: ProductDetail }) {
  const { can } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canManage = can('catalog.manage');
  const [deleting, setDeleting] = useState<ProductDetail | null>(null);

  const status = useMutation({
    mutationFn: (action: StatusAction) =>
      api.products.updateStatus(product.id, { status: action.to }),
    onSuccess: async (saved, action) => {
      toast({ title: action.done, description: saved.name });
      queryClient.setQueryData(queryKeys.catalog.product(saved.id), saved);
      await queryClient.invalidateQueries({ queryKey: queryKeys.catalog.all });
    },
    onError: (error) =>
      toast({
        variant: 'error',
        title: 'Could not change the status',
        description: errorMessage(error),
      }),
  });

  return (
    <>
      <PageHeader
        parents={PARENTS}
        title={product.name}
        description={`${product.category.name} · ${INVENTORY_MODEL_LABELS[product.inventoryModel]} · ${product.stock.available.toLocaleString()} of ${product.stock.total.toLocaleString()} available`}
        badge={<StatusBadge map={PRODUCT_STATUS} status={product.status} />}
        actions={
          canManage && (
            <div className="flex flex-wrap gap-2">
              {STATUS_ACTIONS[product.status].map((action) => (
                <Button
                  key={action.to}
                  variant={action.primary ? 'primary' : 'outline'}
                  disabled={status.isPending}
                  onClick={() => status.mutate(action)}
                >
                  {status.isPending && status.variables.to === action.to && <Spinner />}
                  {action.label}
                </Button>
              ))}
              <Button
                variant="outline"
                className="text-destructive"
                onClick={() => setDeleting(product)}
              >
                Delete
              </Button>
            </div>
          )
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
          {product.sku && (
            <CardDescription>
              SKU <code>{product.sku}</code>
            </CardDescription>
          )}
        </CardHeader>
        <CardContent>
          <ProductForm product={product} readOnly={!canManage} />
        </CardContent>
      </Card>

      <ProductPicturesCard product={product} canManage={canManage} />
      <StockCard product={product} />
      {product.inventoryModel !== 'RESOURCE' && (
        <VariantsCard product={product} canManage={canManage} />
      )}
      <LinksCard product={product} canManage={canManage} />
      {can('pricing.read') && (
        <>
          <RatesCard product={product} />
          <RentalRulesCard product={product} />
        </>
      )}

      <ConfirmAction
        target={deleting}
        onClose={() => setDeleting(null)}
        title="Delete this product?"
        description={(target) =>
          `${target.name} will be deleted with its variants and links. A product that has stock, assets, or resources cannot be deleted; archive it instead.`
        }
        confirmLabel="Delete product"
        action={(target) => api.products.remove(target.id)}
        success={(target) => ({ title: 'Product deleted', description: target.name })}
        onSuccess={() => router.push('/app/products')}
      />
    </>
  );
}

function ProductLoader({ id }: { id: string }) {
  const product = useProduct(id);
  // Data from an earlier load stays on screen if a background refresh fails.
  if (product.data) return <ProductView key={product.data.id} product={product.data} />;
  return (
    <>
      <PageHeader parents={PARENTS} title="Product" />
      <Card>
        {product.isPending ? (
          <RowsSkeleton label="Loading the product" rows={8} />
        ) : (
          <ErrorState
            subject="this product"
            error={product.error}
            onRetry={() => void product.refetch()}
            retrying={product.isFetching}
          />
        )}
      </Card>
    </>
  );
}

export function ProductDetailPage({ id }: { id: string }) {
  return (
    <RequirePermission permission="catalog.read">
      <ProductLoader id={id} />
    </RequirePermission>
  );
}
