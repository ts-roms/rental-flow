import type { Metadata } from 'next';
import { PageNotFound } from '@/components/store/page-not-found';

export const metadata: Metadata = { title: 'Not found' };

/** Shown inside the store for a page or product that does not exist. */
export default function NotFound() {
  return <PageNotFound />;
}
