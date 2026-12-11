import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Assets } from './assets-list';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Assets' };

export default function AssetsPage() {
  return (
    // The list keeps its page, search, filters, and sort in the query string.
    <Suspense fallback={<PageSkeleton />}>
      <Assets />
    </Suspense>
  );
}
