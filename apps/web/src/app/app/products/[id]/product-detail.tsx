'use client';

import {
  INVENTORY_MODEL_LABELS,
  RATE_UNIT_LABELS,
  type ProductDetail,
  type ProductStatus,
} from '@rentflow/types';
import { Button, Card, CardContent, Spinner, cn, useToast } from '@rentflow/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Boxes, FileText, Layers, ShieldCheck, Tag, type LucideIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { PRODUCT_STATUS, StatusBadge } from '@/components/catalog/labels';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { IconCardHeader } from '@/components/icon-card-header';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { ProductPicturesCard } from '@/components/storefront-admin/product-pictures-card';
import { api } from '@/lib/api';
import { useAuth, useSession } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { formatMoney } from '@/lib/format';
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

/** One fact about the product at the top of its page. */
function Fact({
  icon: Icon,
  label,
  tone = 'primary',
  children,
}: {
  icon: LucideIcon;
  label: string;
  tone?: 'primary' | 'warning';
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex items-start gap-3 rounded-xl border bg-card p-4',
        tone === 'warning' ? 'border-warning/40 bg-warning/5' : 'border-border',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex size-10 shrink-0 items-center justify-center rounded-lg',
          tone === 'warning' ? 'bg-warning/15 text-warning' : 'bg-primary/10 text-primary',
        )}
      >
        <Icon className="size-5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-xs text-muted-foreground">{label}</span>
        {children}
      </div>
    </div>
  );
}

/** What the product has, what it costs, and what it is worth, read before the details. */
function Facts({ product }: { product: ProductDetail }) {
  const { can } = useAuth();
  const currency = useSession().tenant?.currency ?? '';
  const seesPrices = can('pricing.read');
  const rates = useQuery({
    queryKey: queryKeys.pricing.rates(product.id),
    queryFn: ({ signal }) => api.pricing.rates(product.id, { signal }),
    enabled: seesPrices,
  });
  const { available, total } = product.stock;
  // The rates for every branch and variant: what most customers pay.
  const general = (rates.data ?? []).filter((rate) => !rate.branch && !rate.variant);
  const priced = rates.data ? rates.data.length > 0 : undefined;

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Fact
        icon={Boxes}
        label="Ready to rent"
        tone={total > 0 && available === 0 ? 'warning' : 'primary'}
      >
        <span className="text-lg font-semibold tabular-nums">
          {available.toLocaleString()}{' '}
          <span className="text-sm font-normal text-muted-foreground">
            of {total.toLocaleString()}
          </span>
        </span>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div
            className="h-full rounded-full bg-success"
            style={{ width: `${total === 0 ? 0 : (available / total) * 100}%` }}
          />
        </div>
      </Fact>
      {seesPrices && (
        <Fact icon={Tag} label="Rates" tone={priced === false ? 'warning' : 'primary'}>
          {rates.data ? (
            priced ? (
              <span className="flex flex-col text-sm">
                {(general.length > 0 ? general : rates.data).slice(0, 3).map((rate) => (
                  <span key={rate.id}>
                    <span className="font-semibold tabular-nums">
                      {formatMoney(rate.amount, currency)}
                    </span>{' '}
                    <span className="text-muted-foreground">per {RATE_UNIT_LABELS[rate.unit]}</span>
                  </span>
                ))}
                {general.length === 0 && (
                  <span className="text-xs text-muted-foreground">
                    For some branches or variants only
                  </span>
                )}
              </span>
            ) : (
              <span className="text-sm">
                <span className="font-semibold">No rate yet.</span>{' '}
                <span className="text-muted-foreground">It cannot be booked until it has one.</span>
              </span>
            )
          ) : (
            <span className="text-lg font-semibold">…</span>
          )}
        </Fact>
      )}
      <Fact icon={ShieldCheck} label="Replacement value">
        <span className="text-lg font-semibold tabular-nums">
          {product.replacementValue ? formatMoney(product.replacementValue, currency) : 'Not set'}
        </span>
      </Fact>
      <Fact icon={Layers} label="Variants and linked products">
        <span className="text-lg font-semibold tabular-nums">
          {product.variants.length.toLocaleString()}{' '}
          <span className="text-sm font-normal text-muted-foreground">
            {product.variants.length === 1 ? 'variant' : 'variants'} ·
          </span>{' '}
          {product.links.length.toLocaleString()}{' '}
          <span className="text-sm font-normal text-muted-foreground">linked</span>
        </span>
      </Fact>
    </div>
  );
}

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

      <Facts product={product} />

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <IconCardHeader
              icon={FileText}
              title="Details"
              description={
                product.sku ? (
                  <>
                    SKU <code>{product.sku}</code>
                  </>
                ) : (
                  'What the product is, and how it is tracked.'
                )
              }
            />
            <CardContent>
              <ProductForm product={product} readOnly={!canManage} />
            </CardContent>
          </Card>
          <StockCard product={product} />
          {can('pricing.read') && <RatesCard product={product} />}
          {product.inventoryModel !== 'RESOURCE' && (
            <VariantsCard product={product} canManage={canManage} />
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <ProductPicturesCard product={product} canManage={canManage} />
          <LinksCard product={product} canManage={canManage} />
          {can('pricing.read') && <RentalRulesCard product={product} />}
        </div>
      </div>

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
