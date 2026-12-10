import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Ledger } from './ledger';

export const metadata: Metadata = { title: 'Ledger' };

export default function LedgerPage() {
  return (
    // The ledger keeps its period, account, and page in the query string.
    <Suspense>
      <Ledger />
    </Suspense>
  );
}
