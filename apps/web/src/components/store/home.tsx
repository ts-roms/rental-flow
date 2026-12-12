'use client';

import { Button, Card, EmptyState, Input } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarCheck,
  Clock,
  type LucideIcon,
  Mail,
  MapPin,
  PackageOpen,
  Phone,
  ScrollText,
  Search,
  Tag,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { ErrorState } from '@/components/data-state';
import { api } from '@/lib/api';
import { addressLine, openingHours, storeImageUrl } from '@/lib/store';
import { storeKeys } from '@/lib/store-keys';
import { PRODUCT_GRID, ProductCard, ProductGridSkeleton } from './product-card';
import { useStore } from './store-context';
import { FOCUS_RING, IconTile, StoreMark, TEXT_LINK, toneOf } from './store-ui';

const HOME_PRODUCTS = { pageSize: 8, sort: 'newest' as const };

function Section({
  title,
  lead,
  id,
  action,
  children,
}: {
  title: string;
  lead?: string;
  id?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-label={title} className="flex scroll-mt-24 flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-2xl font-bold tracking-tight">{title}</h2>
          {lead && <p className="text-sm text-muted-foreground sm:text-base">{lead}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function InfoCard({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <Card className="flex min-w-0 flex-col gap-4 rounded-2xl p-5 sm:p-6">
      <div className="flex items-center gap-3">
        <IconTile>
          <Icon />
        </IconTile>
        <h3 className="text-base font-semibold tracking-tight">{title}</h3>
      </div>
      {children}
    </Card>
  );
}

function Policy({ title, text }: { title: string; text: string }) {
  if (!text) return null;
  return (
    <InfoCard icon={ScrollText} title={title}>
      <p className="whitespace-pre-line break-words text-sm leading-relaxed text-muted-foreground">
        {text}
      </p>
    </InfoCard>
  );
}

const phoneHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

const plural = (count: number, one: string) =>
  `${count.toLocaleString()} ${one}${count === 1 ? '' : 's'}`;

export function StoreHome() {
  const { slug, info, href } = useStore();
  const router = useRouter();
  const searchId = useId();
  const [search, setSearch] = useState('');
  const products = useQuery({
    queryKey: storeKeys.products(slug, HOME_PRODUCTS),
    queryFn: ({ signal }) => api.store(slug).products(HOME_PRODUCTS, { signal }),
  });

  const topCategories = info.categories.filter((category) => category.parentId === null);
  const categories = topCategories.length > 0 ? topCategories : info.categories;
  const address = addressLine([info.addressLine, info.city, info.province]);
  const hasPolicies = Boolean(info.bookingPolicy || info.rentalPolicy || info.cancellationPolicy);
  const hasContact = Boolean(address || info.contactPhone || info.contactEmail);
  const find = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const q = search.trim();
    router.push(href(q ? `/products?q=${encodeURIComponent(q)}` : '/products'));
  };
  const heroFocus =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar';

  return (
    <>
      {/* Dark in both themes: over the business's banner when it has one, over the brand colours when not. */}
      <section
        aria-label={info.name}
        className="relative isolate overflow-hidden rounded-3xl bg-sidebar text-sidebar-foreground shadow-raised"
      >
        {info.bannerPath ? (
          <>
            {/* The banner is decoration behind the name; a missing one leaves the plain background. */}
            <img
              src={storeImageUrl(info.bannerPath)}
              alt=""
              decoding="async"
              className="absolute inset-0 -z-20 size-full object-cover"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 -z-10 bg-linear-to-t from-black/85 via-black/55 to-black/30"
            />
          </>
        ) : (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-24 -top-32 -z-10 size-96 rounded-full bg-sidebar-marker/30 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-40 -left-24 -z-10 size-96 rounded-full bg-sidebar-accent/70 blur-3xl"
            />
          </>
        )}
        <div className="flex flex-col items-start gap-6 px-6 py-12 sm:px-10 sm:py-16 lg:px-14 lg:py-20">
          <StoreMark
            name={info.name}
            logoPath={info.logoPath}
            className="size-14 rounded-2xl text-xl"
          />
          <div className="flex max-w-2xl flex-col gap-3">
            <h1 className="break-words text-4xl font-bold tracking-tight text-balance sm:text-5xl">
              {info.name}
            </h1>
            {info.tagline && (
              <p className="text-lg text-white/80 text-pretty sm:text-xl">{info.tagline}</p>
            )}
          </div>
          <form
            role="search"
            onSubmit={find}
            className="flex w-full max-w-xl items-center gap-2 rounded-2xl border border-white/15 bg-white/10 p-1.5 backdrop-blur-sm"
          >
            <label htmlFor={searchId} className="sr-only">
              Search the products
            </label>
            <div className="relative min-w-0 flex-1">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-white/70"
              />
              <Input
                id={searchId}
                type="search"
                value={search}
                maxLength={80}
                autoComplete="off"
                placeholder="What are you looking for?"
                onChange={(event) => setSearch(event.target.value)}
                className="h-10 border-0 bg-transparent pl-9 text-white shadow-none placeholder:text-white/60 focus-visible:ring-white/60"
              />
            </div>
            <Button
              type="submit"
              className="bg-white text-slate-900 hover:bg-white/90 focus-visible:ring-white focus-visible:ring-offset-sidebar"
            >
              Search
            </Button>
          </form>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={href('/products')}
              className={`inline-flex h-11 items-center gap-2 rounded-lg bg-white px-6 text-sm font-semibold text-slate-900 shadow-sm transition-colors hover:bg-white/90 ${heroFocus}`}
            >
              {info.onlineBooking ? 'Browse and book' : 'Browse products'}
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
            <a
              href="#contact"
              className={`inline-flex h-11 items-center rounded-lg px-5 text-sm font-semibold text-white ring-1 ring-inset ring-white/30 transition-colors hover:bg-white/10 ${heroFocus}`}
            >
              Contact and locations
            </a>
          </div>
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-white/80">
            <li className="flex items-center gap-2">
              <CalendarCheck aria-hidden="true" className="size-4 shrink-0" />
              {info.onlineBooking
                ? 'Check availability and book online'
                : 'Check availability and prices online'}
            </li>
            {info.branches.length > 0 && (
              <li className="flex items-center gap-2">
                <MapPin aria-hidden="true" className="size-4 shrink-0" />
                {info.branches.length === 1
                  ? (info.branches[0]?.name ?? '1 branch')
                  : `${info.branches.length.toLocaleString()} branches`}
              </li>
            )}
          </ul>
        </div>
      </section>

      {categories.length > 0 && (
        <Section title="Categories" lead="Choose what you are looking for.">
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((category) => (
              <li key={category.id} className="min-w-0">
                <Link
                  href={href(`/products?category=${encodeURIComponent(category.slug)}`)}
                  className={`group flex h-full items-center gap-4 rounded-2xl border border-border bg-card p-4 shadow-card transition hover:border-primary/40 hover:shadow-raised ${FOCUS_RING}`}
                >
                  <span
                    aria-hidden="true"
                    className={`flex size-12 shrink-0 items-center justify-center rounded-xl ${toneOf(category.id)}`}
                  >
                    <Tag className="size-5" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="break-words font-semibold">{category.name}</span>
                    {category.description && (
                      <span className="line-clamp-2 text-sm text-muted-foreground">
                        {category.description}
                      </span>
                    )}
                    {category.productCount > 0 && (
                      <span className="text-xs font-medium text-muted-foreground">
                        {plural(category.productCount, 'product')}
                      </span>
                    )}
                  </span>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section
        title="Products"
        lead="The latest additions."
        action={
          <Link
            href={href('/products')}
            className={`${TEXT_LINK} inline-flex items-center gap-1 text-sm`}
          >
            See all products
            <ArrowRight aria-hidden="true" className="size-3.5" />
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

      {info.about && (
        <Section title="About us">
          <Card className="rounded-2xl p-6 sm:p-8">
            <p className="max-w-3xl whitespace-pre-line break-words leading-relaxed text-muted-foreground">
              {info.about}
            </p>
          </Card>
        </Section>
      )}

      {info.onlineBooking && (
        <Section
          title="How booking works"
          lead="Three steps, and you see the full price before you send."
        >
          <ol className="grid gap-4 md:grid-cols-3">
            {[
              {
                icon: Search,
                title: 'Choose a product',
                body: 'Browse by category or search for what you need.',
              },
              {
                icon: CalendarCheck,
                title: 'Pick your time',
                body: 'See what is free on the calendar and what it costs, add-ons included.',
              },
              {
                icon: Wallet,
                title: 'Book and follow it',
                body: 'Send your booking, then follow its status and payments from your account.',
              },
            ].map(({ icon: Icon, title, body }, index) => (
              <li
                key={title}
                className="flex gap-4 rounded-2xl border border-border bg-card p-5 shadow-card"
              >
                <IconTile>
                  <Icon />
                </IconTile>
                <div className="flex min-w-0 flex-col gap-1">
                  <h3 className="font-semibold">
                    <span className="text-muted-foreground">{index + 1}. </span>
                    {title}
                  </h3>
                  <p className="text-sm text-muted-foreground">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </Section>
      )}

      <Section title="Visit us" id="contact">
        <div className={`grid gap-4 md:grid-cols-2 ${hasContact ? 'lg:grid-cols-3' : ''}`}>
          <InfoCard icon={MapPin} title={info.branches.length === 1 ? 'Location' : 'Locations'}>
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
                      {where && <span className="break-words text-muted-foreground">{where}</span>}
                      {branch.phone && (
                        <a href={phoneHref(branch.phone)} className={`${TEXT_LINK} self-start`}>
                          {branch.phone}
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </InfoCard>

          <InfoCard icon={Clock} title="Opening hours">
            <dl className="flex flex-col gap-1.5 text-sm">
              {openingHours(info.businessHours).map((row) => (
                <div key={row.day} className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">{row.day}</dt>
                  <dd className="text-right font-medium tabular-nums">{row.hours}</dd>
                </div>
              ))}
            </dl>
            <p className="text-xs text-muted-foreground">Times are in {info.timezone} time.</p>
          </InfoCard>

          {hasContact && (
            <InfoCard icon={Phone} title="Contact">
              <ul className="flex flex-col gap-3 text-sm">
                {address && (
                  <li className="flex items-start gap-2.5">
                    <MapPin
                      aria-hidden="true"
                      className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                    />
                    <span className="min-w-0 break-words">{address}</span>
                  </li>
                )}
                {info.contactPhone && (
                  <li className="flex items-start gap-2.5">
                    <Phone
                      aria-hidden="true"
                      className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                    />
                    <a href={phoneHref(info.contactPhone)} className={TEXT_LINK}>
                      {info.contactPhone}
                    </a>
                  </li>
                )}
                {info.contactEmail && (
                  <li className="flex items-start gap-2.5">
                    <Mail
                      aria-hidden="true"
                      className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                    />
                    <a
                      href={`mailto:${info.contactEmail}`}
                      className={`${TEXT_LINK} min-w-0 break-all`}
                    >
                      {info.contactEmail}
                    </a>
                  </li>
                )}
              </ul>
            </InfoCard>
          )}
        </div>
      </Section>

      {hasPolicies && (
        <Section
          title="Policies"
          id="policies"
          lead={info.onlineBooking ? 'You are asked to accept these when you book.' : undefined}
        >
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
