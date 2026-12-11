import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Calendar } from './calendar';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Calendar' };

export default function CalendarPage() {
  return (
    // The branch, the view, and the date shown live in the query string.
    <Suspense fallback={<PageSkeleton />}>
      <Calendar />
    </Suspense>
  );
}
