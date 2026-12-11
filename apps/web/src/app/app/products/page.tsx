import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Products } from './products-list';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Products' };

export default function ProductsPage() {
  return (
    // The list keeps its page, search, filters, and sort in the query string.
    <Suspense fallback={<PageSkeleton />}>
      <Products />
    </Suspense>
  );
}
