import type { Metadata } from 'next';
import { Suspense } from 'react';
import { NotificationSettingsScreen } from './notification-settings';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Notification settings' };

export default function NotificationSettingsPage() {
  return (
    // The open tab, the chosen notification, and the log's filters are kept in the query string.
    <Suspense fallback={<PageSkeleton />}>
      <NotificationSettingsScreen />
    </Suspense>
  );
}
