import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Catalogue } from '@/components/store/catalogue';
import { storeMetadata } from '@/lib/store-server';
import { StorePageSkeleton } from '@/components/page-skeleton';

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return storeMetadata(slug, '/products', { title: 'Products' });
}

export default function ProductsPage() {
  return (
    // The catalogue keeps its filters in the query string, which needs a Suspense boundary.
    <Suspense fallback={<StorePageSkeleton />}>
      <Catalogue />
    </Suspense>
  );
}
