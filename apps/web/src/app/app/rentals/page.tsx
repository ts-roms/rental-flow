import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Rentals } from './rentals-list';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Rentals' };

export default function RentalsPage() {
  return (
    // The list keeps its tab, page, and branch in the query string.
    <Suspense fallback={<PageSkeleton />}>
      <Rentals />
    </Suspense>
  );
}
