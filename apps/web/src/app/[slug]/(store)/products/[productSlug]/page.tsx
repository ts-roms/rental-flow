import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ProductDetail } from '@/components/store/product-detail';
import { JsonLd } from '@/components/json-ld';
import {
  getStoreInfo,
  getStoreProduct,
  productStructuredData,
  storeMetadata,
  storeRequest,
  storeUrl,
} from '@/lib/store-server';
import { StorePageSkeleton } from '@/components/page-skeleton';

interface Props {
  params: Promise<{ slug: string; productSlug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, productSlug } = await params;
  const product = await getStoreProduct(slug, productSlug);
  const path = `/products/${productSlug}`;
  if (product.state !== 'found') return storeMetadata(slug, path, { title: 'Product' });
  const { name, summary, imagePath } = product.value;
  return storeMetadata(slug, path, { title: name, description: summary, imagePath });
}

export default async function ProductPage({ params }: Props) {
  const { slug, productSlug } = await params;
  // A product that does not exist is a real 404. When the API cannot be asked, the browser tries.
  const [product, info, request] = await Promise.all([
    getStoreProduct(slug, productSlug),
    getStoreInfo(slug),
    storeRequest(),
  ]);
  if (product.state === 'missing') notFound();
  return (
    <>
      {product.state === 'found' && info.state === 'found' && (
        <JsonLd
          data={productStructuredData(
            info.value,
            product.value,
            storeUrl(slug, `/products/${productSlug}`, request),
          )}
        />
      )}
      <Suspense fallback={<StorePageSkeleton />}>
        <ProductDetail productSlug={productSlug} />
      </Suspense>
    </>
  );
}
