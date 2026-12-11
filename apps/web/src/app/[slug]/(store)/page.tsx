import type { Metadata } from 'next';
import { JsonLd } from '@/components/json-ld';
import { StoreHome } from '@/components/store/home';
import {
  getStoreInfo,
  storeMetadata,
  storeRequest,
  storeStructuredData,
  storeUrl,
} from '@/lib/store-server';

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const { title: _inherited, ...page } = await storeMetadata(slug, '/');
  return page;
}

export default async function StoreHomePage({ params }: Props) {
  const { slug } = await params;
  const [info, request] = await Promise.all([getStoreInfo(slug), storeRequest()]);
  return (
    <>
      {info.state === 'found' && (
        <JsonLd data={storeStructuredData(info.value, storeUrl(slug, '/', request))} />
      )}
      <StoreHome />
    </>
  );
}
