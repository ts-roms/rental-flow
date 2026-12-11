import { ApiError, createApiClient } from '@rentflow/sdk';
import type { StoreInfo, StoreProductDetail } from '@rentflow/types';
import { productSlugParamSchema, storeSlugParamSchema } from '@rentflow/validation';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { cache } from 'react';
import { apiRequestUrl } from '@/lib/api';
import { appUrl as siteUrl } from '@/lib/site';
import { storeHref, storeImageUrl } from '@/lib/store';
import { STORE_DOMAIN_HEADER } from '@/lib/store-domain';

/**
 * Server-side reads of the public site, for metadata and the first render.
 * They carry no cookies, are kept for a minute (the calls all come from this
 * server's address, and the API limits calls per address), and never make a
 * page fail: when the API cannot be reached the answer is "unknown".
 */
const serverApi = createApiClient({
  baseUrl: apiRequestUrl(),
  fetch: (input, init) => fetch(input, { ...init, credentials: 'omit', next: { revalidate: 60 } }),
});

const TIMEOUT_MS = 4000;

export type Lookup<T> =
  | { state: 'found'; value: T }
  /** The API says there is no such thing. */
  | { state: 'missing' }
  /** The API could not be asked. The browser will try again. */
  | { state: 'unknown' };

async function lookup<T>(call: () => Promise<T>): Promise<Lookup<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const value = await Promise.race([
      call(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('The API took too long')), TIMEOUT_MS);
      }),
    ]);
    return { state: 'found', value };
  } catch (error) {
    return error instanceof ApiError && error.status === 404
      ? { state: 'missing' }
      : { state: 'unknown' };
  } finally {
    clearTimeout(timer);
  }
}

/** The business at this address. Asked once per request however many callers there are. */
export const getStoreInfo = cache((slug: string): Promise<Lookup<StoreInfo>> => {
  // An address that could never be a business is not worth a call.
  if (storeSlugParamSchema.safeParse(slug).data !== slug) {
    return Promise.resolve({ state: 'missing' });
  }
  return lookup(() => serverApi.store(slug).info());
});

export const getStoreProduct = cache(
  (slug: string, productSlug: string): Promise<Lookup<StoreProductDetail>> => {
    if (productSlugParamSchema.safeParse(productSlug).data !== productSlug) {
      return Promise.resolve({ state: 'missing' });
    }
    return lookup(() => serverApi.store(slug).product(productSlug));
  },
);

export interface StoreRequest {
  /** The page is being served on the business's own domain. */
  customDomain: boolean;
  /** The origin of the site as the visitor sees it. */
  origin: string;
  /** The origin of the RentFlow application itself. */
  appUrl: string;
}

/** The most products a store's sitemap lists: ten calls of a hundred. */
const SITEMAP_PAGES = 10;

/** The address part of every visible product, for the sitemap. Null when the API could not say. */
export async function getStoreProductSlugs(slug: string): Promise<string[] | null> {
  const slugs: string[] = [];
  for (let page = 1; page <= SITEMAP_PAGES; page += 1) {
    const result = await lookup(() => serverApi.store(slug).products({ page, pageSize: 100 }));
    if (result.state !== 'found') return page === 1 ? null : slugs;
    slugs.push(...result.value.items.map((product) => product.slug));
    if (page >= result.value.pagination.totalPages) break;
  }
  return slugs;
}

/** How this request reached the store, as the proxy reported it. */
export async function storeRequest(): Promise<StoreRequest> {
  const list = await headers();
  const appUrl = siteUrl();
  const host = list.get('host');
  const customDomain = list.get(STORE_DOMAIN_HEADER) === '1' && Boolean(host);
  return { customDomain, appUrl, origin: customDomain ? `https://${host}` : appUrl };
}

interface PageMeta {
  /** Left out on the home page, which takes the business's name. */
  title?: string;
  description?: string;
  /** A picture's path under the API. */
  imagePath?: string | null;
  /** Keep the page out of search engines: sign-in, checkout, and account pages. */
  noindex?: boolean;
}

function clip(text: string, max = 160): string | undefined {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (!flat) return undefined;
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/**
 * Metadata for one page of a store: title, description, canonical address and
 * Open Graph. `path` is the page inside the store, such as "/products".
 * Falls back to plain metadata when the business could not be read.
 */
export async function storeMetadata(
  slug: string,
  path: string,
  page: PageMeta = {},
): Promise<Metadata> {
  const [info, request] = await Promise.all([getStoreInfo(slug), storeRequest()]);
  const robots = page.noindex ? { index: false, follow: false } : undefined;
  if (info.state !== 'found') return { title: page.title, robots };

  const store = info.value;
  const description = clip(page.description ?? '') ?? clip(store.tagline) ?? clip(store.about);
  const image = page.imagePath ?? store.bannerPath ?? store.logoPath;
  const canonical = storeHref(slug, path, request.customDomain);
  return {
    title: page.title,
    description,
    robots,
    applicationName: store.name,
    // The browser tab shows the business's own logo when it has one.
    icons: store.logoPath ? { icon: storeImageUrl(store.logoPath) } : undefined,
    twitter: { card: image ? 'summary_large_image' : 'summary' },
    alternates: page.noindex ? undefined : { canonical },
    openGraph: {
      type: 'website',
      siteName: store.name,
      title: page.title ? `${page.title} · ${store.name}` : store.name,
      description,
      url: canonical,
      images: image ? [{ url: storeImageUrl(image) }] : undefined,
    },
  };
}

/** A page of the store as a full address, for sitemaps and structured data. */
export function storeUrl(slug: string, path: string, request: StoreRequest): string {
  const href = storeHref(slug, path, request.customDomain);
  return `${request.origin}${href === '/' ? '' : href}` || request.origin;
}

/** The business itself, as schema.org describes one. */
export function storeStructuredData(store: StoreInfo, url: string): Record<string, unknown> {
  const image = store.bannerPath ?? store.logoPath;
  const hasAddress = Boolean(store.addressLine || store.city || store.province);
  return {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: store.name,
    url,
    description: clip(store.tagline) ?? clip(store.about, 300),
    image: image ? storeImageUrl(image) : undefined,
    logo: store.logoPath ? storeImageUrl(store.logoPath) : undefined,
    telephone: store.contactPhone || undefined,
    email: store.contactEmail || undefined,
    address: hasAddress
      ? {
          '@type': 'PostalAddress',
          streetAddress: store.addressLine || undefined,
          addressLocality: store.city || undefined,
          addressRegion: store.province || undefined,
        }
      : undefined,
  };
}

/** One product, with what it costs to rent per unit of time. */
export function productStructuredData(
  store: StoreInfo,
  product: StoreProductDetail,
  url: string,
): Record<string, unknown> {
  const images = product.images.map((image) => storeImageUrl(image.path));
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    url,
    description: clip(product.description, 500) ?? clip(product.summary),
    category: product.category.name,
    image: images.length > 0 ? images : undefined,
    brand: { '@type': 'Organization', name: store.name },
    offers:
      product.prices.length > 0
        ? product.prices.map((price) => ({
            '@type': 'Offer',
            url,
            businessFunction: 'http://purl.org/goodrelations/v1#LeaseOut',
            priceSpecification: {
              '@type': 'UnitPriceSpecification',
              price: price.amount,
              priceCurrency: store.currency,
              unitText: price.unit.toLowerCase(),
            },
          }))
        : undefined,
  };
}
