import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Maintenance } from './maintenance';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Maintenance' };

export default function MaintenancePage() {
  return (
    // The open tab, page, and filters are kept in the query string.
    <Suspense fallback={<PageSkeleton />}>
      <Maintenance />
    </Suspense>
  );
}
