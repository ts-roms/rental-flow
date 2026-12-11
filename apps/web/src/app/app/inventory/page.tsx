import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Inventory } from './inventory';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Inventory' };

export default function InventoryPage() {
  return (
    // The tab, page, search, and filters live in the query string.
    <Suspense fallback={<PageSkeleton />}>
      <Inventory />
    </Suspense>
  );
}
