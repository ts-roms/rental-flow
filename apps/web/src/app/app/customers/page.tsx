import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Customers } from './customers';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Customers' };

export default function CustomersPage() {
  return (
    // The list keeps its page, search, and filter in the query string.
    <Suspense fallback={<PageSkeleton />}>
      <Customers />
    </Suspense>
  );
}
