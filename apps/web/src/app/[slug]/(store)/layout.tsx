import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { StoreProvider } from '@/components/store/store-context';
import { StoreFrame } from '@/components/store/store-frame';
import { getStoreInfo, storeMetadata, storeRequest } from '@/lib/store-server';

interface StoreLayoutProps {
  children: ReactNode;
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: StoreLayoutProps): Promise<Metadata> {
  const { slug } = await params;
  const [info, request, page] = await Promise.all([
    getStoreInfo(slug),
    storeRequest(),
    storeMetadata(slug, '/'),
  ]);
  const name = info.state === 'found' ? info.value.name : 'RentFlow';
  return {
    ...page,
    // Each indexable page states its own canonical address.
    alternates: undefined,
    // Canonical and Open Graph addresses are relative to the site the visitor is on.
    metadataBase: new URL(request.origin),
    title: { default: name, template: `%s · ${name}` },
  };
}

/**
 * The public site of one business. The business is read on the server so an
 * unknown address is a real 404; when the API cannot be reached the browser
 * tries again and shows what went wrong.
 */
export default async function StoreLayout({ children, params }: StoreLayoutProps) {
  const { slug } = await params;
  const [info, request] = await Promise.all([getStoreInfo(slug), storeRequest()]);
  if (info.state === 'missing') notFound();
  return (
    <StoreProvider
      slug={slug}
      customDomain={request.customDomain}
      appUrl={request.appUrl}
      initialInfo={info.state === 'found' ? info.value : null}
    >
      <StoreFrame>{children}</StoreFrame>
    </StoreProvider>
  );
}
