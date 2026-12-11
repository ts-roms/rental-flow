import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Notifications } from './notifications';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Notifications' };

export default function NotificationsPage() {
  return (
    // The open tab, the page and the "unread only" choice are kept in the query string.
    <Suspense fallback={<PageSkeleton />}>
      <Notifications />
    </Suspense>
  );
}
