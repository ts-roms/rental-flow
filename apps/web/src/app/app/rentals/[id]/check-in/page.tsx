import type { Metadata } from 'next';
import { CheckInPage } from './check-in';

export const metadata: Metadata = { title: 'Take back' };

export default async function RentalCheckInPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CheckInPage id={id} />;
}
