import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Assets } from './assets-list';

export const metadata: Metadata = { title: 'Assets' };

export default function AssetsPage() {
  return (
    // The list keeps its page, search, filters, and sort in the query string.
    <Suspense>
      <Assets />
    </Suspense>
  );
}
