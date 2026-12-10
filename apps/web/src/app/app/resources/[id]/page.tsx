import type { Metadata } from 'next';
import { ResourceDetailPage } from './resource-detail';

export const metadata: Metadata = { title: 'Resource' };

export default async function ResourcePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ResourceDetailPage id={id} />;
}
