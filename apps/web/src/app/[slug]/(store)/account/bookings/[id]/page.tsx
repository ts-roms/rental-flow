import type { Metadata } from 'next';
import { Suspense } from 'react';
import { BookingDetail } from '@/components/store/booking-detail';

export const metadata: Metadata = { title: 'Booking' };

export default async function AccountBookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense>
      <BookingDetail id={id} />
    </Suspense>
  );
}
