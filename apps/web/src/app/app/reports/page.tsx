import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Reports } from './reports';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Reports' };

export default function ReportsPage() {
  return (
    // The open tab, the period, and the filters are kept in the query string.
    <Suspense fallback={<PageSkeleton />}>
      <Reports />
    </Suspense>
  );
}
