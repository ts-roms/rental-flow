import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AccountBookings } from '@/components/store/account-bookings';
import { StorePageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Your bookings' };

export default function AccountBookingsPage() {
  return (
    <Suspense fallback={<StorePageSkeleton />}>
      <AccountBookings />
    </Suspense>
  );
}
