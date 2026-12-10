import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Payments } from './payments-list';

export const metadata: Metadata = { title: 'Payments' };

export default function PaymentsPage() {
  return (
    // The list keeps its page, search, and filters in the query string.
    <Suspense>
      <Payments />
    </Suspense>
  );
}
