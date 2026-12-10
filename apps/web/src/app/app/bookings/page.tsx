import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Bookings } from './bookings-list';

export const metadata: Metadata = { title: 'Bookings' };

export default function BookingsPage() {
  return (
    // The list keeps its page, search, and filters in the query string.
    <Suspense>
      <Bookings />
    </Suspense>
  );
}
