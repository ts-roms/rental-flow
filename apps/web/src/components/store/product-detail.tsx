'use client';

import { ApiError } from '@rentflow/sdk';
import type { StoreProductDetail, StoreProductRules } from '@rentflow/types';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ErrorState } from '@/components/data-state';
import { Detail, DetailList } from '@/components/detail-list';
import { addOnPrice, formatDuration } from '@/components/pricing/labels';
import { api } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { storeKeys } from '@/lib/store-keys';
import { BookingPanel } from './booking-panel';
import { PageNotFound } from './page-not-found';
import { useStore } from './store-context';
import { StoreImage } from './store-image';

const RATE_HEADINGS = {
  HALF_HOUR: 'Per half hour',
  HOUR: 'Per hour',
  DAY: 'Per day (24 hours)',
  WEEK: 'Per week (7 days)',
  MONTH: 'Per month (30 days)',
  FIXED: 'Fixed price per booking',
} as const;

const plural = (count: number, unit: string) =>
  `${count.toLocaleString()} ${unit}${count === 1 ? '' : 's'}`;

/** The rental rules a customer should know before choosing a time. */
function ruleFacts(rules: StoreProductRules): { label: string; value: string }[] {
  const facts: { label: string; value: string }[] = [];
  if (rules.minDurationMinutes) {
    facts.push({ label: 'Shortest rental', value: formatDuration(rules.minDurationMinutes) });
  }
  if (rules.maxDurationMinutes) {
    facts.push({ label: 'Longest rental', value: formatDuration(rules.maxDurationMinutes) });
  }
  if (rules.durationStepMinutes) {
    facts.push({
      label: 'Rentals start and end in steps of',
      value: formatDuration(rules.durationStepMinutes),
    });
  }
  if (rules.minLeadMinutes) {
    facts.push({ label: 'Book at least', value: `${formatDuration(rules.minLeadMinutes)} ahead` });
  }
  if (rules.maxAdvanceDays !== null) {
    facts.push({ label: 'Book up to', value: `${plural(rules.maxAdvanceDays, 'day')} ahead` });
  }
  if (rules.withinBusinessHours) {
    facts.push({ label: 'Pick-up and return', value: 'During opening hours only' });
  }
  facts.push({
    label: 'Extending a rental',
    value: rules.extensionAllowed ? 'Can be requested' : 'Not offered',
  });
  facts.push({
    label: 'Refund when cancelling',
    value:
      rules.cancellationTiers.length === 0
        ? 'No refund once booked'
        : [...rules.cancellationTiers]
            .sort((a, b) => b.hoursBefore - a.hoursBefore)
            .map(
              (tier) =>
                `${tier.refundPercent}% when at least ${plural(tier.hoursBefore, 'hour')} before`,
            )
            .join('; '),
  });
  return facts;
}

function Gallery({ product }: { product: StoreProductDetail }) {
  const [shownId, setShownId] = useState<string | null>(null);
  const shown = product.images.find((image) => image.id === shownId) ?? product.images[0];
  return (
    <div className="flex flex-col gap-2">
      <StoreImage
        path={shown?.path ?? product.imagePath}
        alt={shown?.altText || product.name}
        eager
        className="rounded-lg"
      />
      {product.images.length > 1 && (
        <ul aria-label="Pictures" className="flex gap-2 overflow-x-auto pb-1">
          {product.images.map((image, index) => (
            <li key={image.id} className="shrink-0">
              <button
                type="button"
                aria-label={`Show picture ${index + 1} of ${product.images.length}`}
                aria-pressed={image.id === shown?.id}
                onClick={() => setShownId(image.id)}
                className={`block rounded-md border-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  image.id === shown?.id ? 'border-primary' : 'border-transparent'
                }`}
              >
                <StoreImage path={image.path} alt="" className="w-20" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Loading() {
  return (
    <div
      role="status"
      aria-label="Loading the product"
      className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]"
    >
      <div className="flex flex-col gap-4">
        <Skeleton className="aspect-[4/3] w-full" />
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-20 w-full" />
      </div>
      <Skeleton className="h-96 w-full" />
    </div>
  );
}

export function ProductDetail({ productSlug }: { productSlug: string }) {
  const { slug, info, href } = useStore();
  const product = useQuery({
    queryKey: storeKeys.product(slug, productSlug),
    queryFn: ({ signal }) => api.store(slug).product(productSlug, { signal }),
  });

  if (product.isPending) return <Loading />;
  if (product.isError) {
    if (product.error instanceof ApiError && product.error.status === 404) {
      return (
        <PageNotFound
          title="This product is not available"
          description="It may have been taken down. Have a look at what else there is."
        />
      );
    }
    return (
      <Card>
        <ErrorState
          subject="this product"
          error={product.error}
          onRetry={() => void product.refetch()}
          retrying={product.isFetching}
        />
      </Card>
    );
  }

  const item = product.data;
  const crumb =
    'rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
  return (
    <>
      <nav aria-label="Breadcrumb">
        <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <Link href={href('/products')} className={crumb}>
              Products
            </Link>
            <ChevronRight aria-hidden="true" className="size-3.5" />
          </li>
          <li className="flex items-center gap-1.5">
            <Link
              href={href(`/products?category=${encodeURIComponent(item.category.slug)}`)}
              className={crumb}
            >
              {item.category.name}
            </Link>
            <ChevronRight aria-hidden="true" className="size-3.5" />
          </li>
          <li aria-current="page" className="min-w-0 break-words font-medium text-foreground">
            {item.name}
          </li>
        </ol>
      </nav>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Gallery product={item} />
          <h1 className="break-words text-2xl font-semibold tracking-tight">{item.name}</h1>
        </div>

        {/* On a phone the panel comes right after the pictures; on a wide screen it sits alongside. */}
        <div className="min-w-0 lg:sticky lg:top-4 lg:row-span-2">
          {/* A different product starts from a clean choice. */}
          <BookingPanel key={item.id} product={item} />
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          {item.description && (
            <section aria-label="Description">
              <p className="whitespace-pre-line break-words text-sm leading-relaxed">
                {item.description}
              </p>
            </section>
          )}

          {item.attributes.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Details</CardTitle>
              </CardHeader>
              <CardContent>
                <DetailList>
                  {item.attributes.map((attribute) => (
                    <Detail key={attribute.label} label={attribute.label}>
                      {attribute.value}
                    </Detail>
                  ))}
                </DetailList>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Prices</CardTitle>
            </CardHeader>
            {item.prices.length === 0 ? (
              <CardContent>
                <p className="text-sm text-muted-foreground">
                  Ask the business for the price of this product.
                </p>
              </CardContent>
            ) : (
              <>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Rate</TableHead>
                      <TableHead className="text-right">Price</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {item.prices.map((price) => (
                      <TableRow key={price.unit}>
                        <TableCell>{RATE_HEADINGS[price.unit]}</TableCell>
                        <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                          {formatMoney(price.amount, info.currency)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <p className="p-5 text-xs text-muted-foreground">
                  A branch, a busy time, or a longer rental can change the price. The price shown
                  when you choose your time is the one that counts.
                </p>
              </>
            )}
          </Card>

          {item.addOns.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Extras and fees</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col divide-y divide-border">
                  {item.addOns.map((addOn) => (
                    <li
                      key={addOn.id}
                      className="flex flex-col gap-0.5 py-2.5 text-sm first:pt-0 last:pb-0"
                    >
                      <div className="flex items-baseline justify-between gap-4">
                        <span className="min-w-0 break-words font-medium">{addOn.name}</span>
                        <span className="shrink-0 text-right tabular-nums">
                          {addOnPrice(addOn, info.currency)}
                        </span>
                      </div>
                      {addOn.description && (
                        <span className="text-muted-foreground">{addOn.description}</span>
                      )}
                      {addOn.mandatory && (
                        <span className="text-xs text-muted-foreground">
                          Added to every booking.
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Good to know</CardTitle>
            </CardHeader>
            <CardContent>
              <DetailList>
                {ruleFacts(item.rules).map((fact) => (
                  <Detail key={fact.label} label={fact.label}>
                    {fact.value}
                  </Detail>
                ))}
              </DetailList>
              <p className="mt-3 text-xs text-muted-foreground">
                A refundable deposit, when one is needed, is shown with the price for the time you
                choose.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
