import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AccountNotifications } from '@/components/store/account-notifications';
import { StorePageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Your notifications' };

export default function AccountNotificationsPage() {
  return (
    // The page of the list is kept in the query string.
    <Suspense fallback={<StorePageSkeleton />}>
      <AccountNotifications />
    </Suspense>
  );
}
