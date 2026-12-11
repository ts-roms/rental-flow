import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CustomerRequests } from './requests';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Customer requests' };

export default function CustomerRequestsPage() {
  return (
    // The list keeps its page, filters, and the open request in the query string.
    <Suspense fallback={<PageSkeleton />}>
      <CustomerRequests />
    </Suspense>
  );
}
