import { RATE_UNIT_LABELS, type StorePrice, type StoreProductCard } from '@rentflow/types';
import { Skeleton } from '@rentflow/ui';
import Link from 'next/link';
import { formatMoney } from '@/lib/format';
import { StoreImage } from './store-image';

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
        className="group flex h-full flex-col overflow-hidden rounded-lg border border-border bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <StoreImage path={product.imagePath} alt="" className="rounded-none" />
        <div className="flex flex-1 flex-col gap-1 p-4">
          <p className="text-xs text-muted-foreground">{product.category.name}</p>
          <h3 className="font-semibold leading-snug underline-offset-4 group-hover:underline">
            {product.name}
          </h3>
          {product.summary && (
            <p className="line-clamp-2 text-sm text-muted-foreground">{product.summary}</p>
          )}
          <p className="mt-auto pt-2 text-sm font-medium">
            {product.fromPrice ? (
              <>
                <span className="font-normal text-muted-foreground">From </span>
                {priceLabel(product.fromPrice, currency)}
              </>
            ) : (
              <span className="font-normal text-muted-foreground">Ask for the price</span>
            )}
          </p>
        </div>
      </Link>
    </li>
  );
}

export const PRODUCT_GRID = 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4';

export function ProductGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading the products" className={PRODUCT_GRID}>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex flex-col gap-3 rounded-lg border border-border p-4">
          <Skeleton className="aspect-[4/3] w-full" />
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ))}
    </div>
  );
}
