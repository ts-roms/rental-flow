import type { Metadata } from 'next';
import { CheckOutPage } from './check-out';

export const metadata: Metadata = { title: 'Hand over' };

export default async function BookingCheckOutPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CheckOutPage bookingId={id} />;
}
