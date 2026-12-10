import type { Metadata } from 'next';
import { StoreNotFound } from '@/components/store/store-not-found';

export const metadata: Metadata = { title: 'Not found' };

/** Shown when the address is not a business with a public site. */
export default function NotFound() {
  return <StoreNotFound />;
}
