import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Finance } from './finance';

export const metadata: Metadata = { title: 'Finance' };

export default function FinancePage() {
  return (
    // The report keeps its period, branch, and page in the query string.
    <Suspense>
      <Finance />
    </Suspense>
  );
}
