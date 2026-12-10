import type { Metadata } from 'next';
import { StoreHome } from '@/components/store/home';
import { storeMetadata } from '@/lib/store-server';

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const { title: _inherited, ...page } = await storeMetadata(slug, '/');
  return page;
}

export default function StoreHomePage() {
  return <StoreHome />;
}
