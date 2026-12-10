import type { Metadata } from 'next';
import { WorkOrderDetailPage } from './work-order-detail';

export const metadata: Metadata = { title: 'Work order' };

export default async function WorkOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <WorkOrderDetailPage id={id} />;
}
