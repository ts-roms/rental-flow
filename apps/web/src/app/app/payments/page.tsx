import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Payments } from './payments-list';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Payments' };

export default function PaymentsPage() {
  return (
    // The list keeps its page, search, and filters in the query string.
    <Suspense fallback={<PageSkeleton />}>
      <Payments />
    </Suspense>
  );
}
