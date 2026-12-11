import { StorePageSkeleton } from '@/components/page-skeleton';

/** Shown at once while the next page in this area is fetched and drawn. */
export default function Loading() {
  return <StorePageSkeleton />;
}
