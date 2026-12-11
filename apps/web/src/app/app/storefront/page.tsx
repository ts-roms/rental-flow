import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Storefront } from './storefront';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Public site' };

export default function StorefrontPage() {
  return (
    // The open tab is kept in the query string.
    <Suspense fallback={<PageSkeleton />}>
      <Storefront />
    </Suspense>
  );
}
