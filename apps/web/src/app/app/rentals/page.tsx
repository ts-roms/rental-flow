import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Rentals } from './rentals-list';

export const metadata: Metadata = { title: 'Rentals' };

export default function RentalsPage() {
  return (
    // The list keeps its tab, page, and branch in the query string.
    <Suspense>
      <Rentals />
    </Suspense>
  );
}
