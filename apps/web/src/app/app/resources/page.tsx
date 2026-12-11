import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Resources } from './resources-list';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Resources' };

export default function ResourcesPage() {
  return (
    // The list keeps its page, search, and filters in the query string.
    <Suspense fallback={<PageSkeleton />}>
      <Resources />
    </Suspense>
  );
}
