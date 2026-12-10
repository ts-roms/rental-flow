import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Reports } from './reports';

export const metadata: Metadata = { title: 'Reports' };

export default function ReportsPage() {
  return (
    // The open tab, the period, and the filters are kept in the query string.
    <Suspense>
      <Reports />
    </Suspense>
  );
}
