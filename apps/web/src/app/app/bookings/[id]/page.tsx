import type { Metadata } from 'next';
import { BookingDetailPage } from './booking-detail';

export const metadata: Metadata = { title: 'Booking' };

export default async function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BookingDetailPage id={id} />;
}
