'use client';

import { Button, Card, CardContent, CardHeader, CardTitle, EmptyState } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { PackageOpen } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ErrorState } from '@/components/data-state';
import { api } from '@/lib/api';
import { addressLine, openingHours } from '@/lib/store';
import { storeKeys } from '@/lib/store-keys';
import { PRODUCT_GRID, ProductCard, ProductGridSkeleton } from './product-card';
import { useStore } from './store-context';
import { StoreImage } from './store-image';

const HOME_PRODUCTS = { pageSize: 8, sort: 'newest' as const };

function Section({
  title,
  id,
  action,
  children,
}: {
  title: string;
  id?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-label={title} className="flex scroll-mt-6 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Policy({ title, text }: { title: string; text: string }) {
  if (!text) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="whitespace-pre-line break-words text-sm text-muted-foreground">{text}</p>
      </CardContent>
    </Card>
  );
}

const phoneHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;
const textLink =
  'rounded font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function StoreHome() {
  const { slug, info, href } = useStore();
  const products = useQuery({
    queryKey: storeKeys.products(slug, HOME_PRODUCTS),
    queryFn: ({ signal }) => api.store(slug).products(HOME_PRODUCTS, { signal }),
  });

  const topCategories = info.categories.filter((category) => category.parentId === null);
  const categories = topCategories.length > 0 ? topCategories : info.categories;
  const address = addressLine([info.addressLine, info.city, info.province]);
  const hasPolicies = Boolean(info.bookingPolicy || info.rentalPolicy || info.cancellationPolicy);
  const hasContact = Boolean(address || info.contactPhone || info.contactEmail);

  return (
    <>
      <section aria-label={info.name} className="flex flex-col gap-5">
        {info.bannerPath && (
          <StoreImage
            path={info.bannerPath}
            alt=""
            ratio="aspect-[16/9] sm:aspect-[3/1]"
            eager
            className="rounded-lg"
          />
        )}
        <div className="flex flex-col gap-3">
          <h1 className="text-3xl font-semibold tracking-tight">{info.name}</h1>
          {info.tagline && <p className="text-lg text-muted-foreground">{info.tagline}</p>}
          <div>
            <Button asChild size="lg">
              <Link href={href('/products')}>
                {info.onlineBooking ? 'Browse and book' : 'Browse products'}
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {info.about && (
        <Section title="About us">
          <p className="max-w-3xl whitespace-pre-line break-words text-sm leading-relaxed text-muted-foreground">
            {info.about}
          </p>
        </Section>
      )}

      {categories.length > 0 && (
        <Section title="Categories">
          <ul className="flex flex-wrap gap-2">
            {categories.map((category) => (
              <li key={category.id}>
                <Link
                  href={href(`/products?category=${encodeURIComponent(category.slug)}`)}
                  className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {category.name}
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section
        title="Products"
        action={
          <Link href={href('/products')} className={`${textLink} text-sm`}>
            See all products
          </Link>
        }
      >
        {products.isPending ? (
          <ProductGridSkeleton />
        ) : products.isError ? (
          <Card>
            <ErrorState
              subject="the products"
              error={products.error}
              onRetry={() => void products.refetch()}
              retrying={products.isFetching}
            />
          </Card>
        ) : products.data.items.length === 0 ? (
          <Card>
            <EmptyState
              icon={<PackageOpen />}
              title="Nothing to rent yet"
              description="This business has not listed any products. Check back soon."
            />
          </Card>
        ) : (
          <ul className={PRODUCT_GRID}>
            {products.data.items.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                currency={info.currency}
                href={href(`/products/${product.slug}`)}
              />
            ))}
          </ul>
        )}
      </Section>

      <Section title="Visit us">
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>{info.branches.length === 1 ? 'Location' : 'Locations'}</CardTitle>
            </CardHeader>
            <CardContent>
              {info.branches.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {address || 'This business has not listed a location.'}
                </p>
              ) : (
                <ul className="flex flex-col divide-y divide-border">
                  {info.branches.map((branch) => {
                    const where = addressLine([branch.addressLine, branch.city, branch.province]);
                    return (
                      <li
                        key={branch.id}
                        className="flex flex-col gap-0.5 py-3 text-sm first:pt-0 last:pb-0"
                      >
                        <span className="font-medium">{branch.name}</span>
                        {where && <span className="text-muted-foreground">{where}</span>}
                        {branch.phone && (
                          <a href={phoneHref(branch.phone)} className={`${textLink} self-start`}>
                            {branch.phone}
                          </a>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Opening hours</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="flex flex-col gap-1.5 text-sm">
                {openingHours(info.businessHours).map((row) => (
                  <div key={row.day} className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">{row.day}</dt>
                    <dd className="text-right font-medium tabular-nums">{row.hours}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-xs text-muted-foreground">
                Times are in {info.timezone} time.
              </p>
            </CardContent>
          </Card>
        </div>
      </Section>

      {hasContact && (
        <Section title="Contact" id="contact">
          <Card>
            <CardContent className="flex flex-col gap-1.5 pt-5 text-sm">
              {address && <p>{address}</p>}
              {info.contactPhone && (
                <p>
                  <a href={phoneHref(info.contactPhone)} className={textLink}>
                    {info.contactPhone}
                  </a>
                </p>
              )}
              {info.contactEmail && (
                <p className="break-all">
                  <a href={`mailto:${info.contactEmail}`} className={textLink}>
                    {info.contactEmail}
                  </a>
                </p>
              )}
            </CardContent>
          </Card>
        </Section>
      )}

      {hasPolicies && (
        <Section title="Policies" id="policies">
          <div className="grid gap-4 lg:grid-cols-3">
            <Policy title="Booking" text={info.bookingPolicy} />
            <Policy title="Rental" text={info.rentalPolicy} />
            <Policy title="Cancellation" text={info.cancellationPolicy} />
          </div>
        </Section>
      )}
    </>
  );
}
