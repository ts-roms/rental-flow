import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AccountBookings } from '@/components/store/account-bookings';

export const metadata: Metadata = { title: 'Your bookings' };

export default function AccountBookingsPage() {
  return (
    <Suspense>
      <AccountBookings />
    </Suspense>
  );
}
