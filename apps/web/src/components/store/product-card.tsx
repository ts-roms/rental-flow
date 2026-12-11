import { RATE_UNIT_LABELS, type StorePrice, type StoreProductCard } from '@rentflow/types';
import { Skeleton } from '@rentflow/ui';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { formatMoney } from '@/lib/format';
import { StoreImage } from './store-image';
import { toneOf } from './store-ui';

/** "₱500.00 per day", or "₱500.00 per booking" for a fixed price. */
export function priceLabel(price: StorePrice, currency: string): string {
  return `${formatMoney(price.amount, currency)} per ${RATE_UNIT_LABELS[price.unit]}`;
}

export function ProductCard({
  product,
  currency,
  href,
}: {
  product: StoreProductCard;
  currency: string;
  href: string;
}) {
  return (
    <li className="min-w-0">
      <Link
        href={href}
        className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-card transition hover:border-primary/40 hover:shadow-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <StoreImage
          path={product.imagePath}
          alt=""
          tone={toneOf(product.category.id)}
          className="rounded-none"
        />
        <div className="flex flex-1 flex-col gap-1.5 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-primary">
            {product.category.name}
          </p>
          <h3 className="break-words font-semibold leading-snug">{product.name}</h3>
          {product.summary && (
            <p className="line-clamp-2 text-sm text-muted-foreground">{product.summary}</p>
          )}
          <div className="mt-auto flex items-end justify-between gap-3 pt-3">
            {product.fromPrice ? (
              <p className="flex min-w-0 flex-col">
                <span className="text-xs text-muted-foreground">From </span>
                <span className="font-bold tabular-nums">
                  {formatMoney(product.fromPrice.amount, currency)}{' '}
                  <span className="text-sm font-normal text-muted-foreground">
                    per {RATE_UNIT_LABELS[product.fromPrice.unit]}
                  </span>
                </span>
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">Ask for the price</p>
            )}
            <span
              aria-hidden="true"
              className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-secondary-foreground transition-colors group-hover:bg-primary group-hover:text-primary-foreground"
            >
              <ArrowRight className="size-4" />
            </span>
          </div>
        </div>
      </Link>
    </li>
  );
}

export const PRODUCT_GRID = 'grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4';

export function ProductGridSkeleton({
  count = 4,
  className = PRODUCT_GRID,
}: {
  count?: number;
  className?: string;
}) {
  return (
    <div role="status" aria-label="Loading the products" className={className}>
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card"
        >
          <Skeleton className="aspect-[4/3] w-full rounded-none" />
          <div className="flex flex-col gap-3 p-4">
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}
