import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Refunds } from './refunds-list';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Refunds' };

export default function RefundsPage() {
  return (
    // The list keeps its page and filters in the query string.
    <Suspense fallback={<PageSkeleton />}>
      <Refunds />
    </Suspense>
  );
}
