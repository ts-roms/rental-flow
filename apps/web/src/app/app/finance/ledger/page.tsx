import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Ledger } from './ledger';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Ledger' };

export default function LedgerPage() {
  return (
    // The ledger keeps its period, account, and page in the query string.
    <Suspense fallback={<PageSkeleton />}>
      <Ledger />
    </Suspense>
  );
}
