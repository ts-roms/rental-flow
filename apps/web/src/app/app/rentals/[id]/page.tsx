import type { Metadata } from 'next';
import { RentalDetailPage } from './rental-detail';

export const metadata: Metadata = { title: 'Rental' };

export default async function RentalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RentalDetailPage id={id} />;
}
