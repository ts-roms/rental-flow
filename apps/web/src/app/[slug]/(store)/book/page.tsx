import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Checkout } from '@/components/store/checkout';
import { storeMetadata } from '@/lib/store-server';
import { StorePageSkeleton } from '@/components/page-skeleton';

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return storeMetadata(slug, '/book', { title: 'Book', noindex: true });
}

export default function BookPage() {
  return (
    <Suspense fallback={<StorePageSkeleton />}>
      <Checkout />
    </Suspense>
  );
}
