import type { Metadata } from 'next';
import { Suspense } from 'react';
import { BookingDetail } from '@/components/store/booking-detail';
import { StorePageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Booking' };

export default async function AccountBookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<StorePageSkeleton />}>
      <BookingDetail id={id} />
    </Suspense>
  );
}
