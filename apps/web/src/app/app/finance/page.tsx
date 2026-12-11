import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Finance } from './finance';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Finance' };

export default function FinancePage() {
  return (
    // The report keeps its period, branch, and page in the query string.
    <Suspense fallback={<PageSkeleton />}>
      <Finance />
    </Suspense>
  );
}
