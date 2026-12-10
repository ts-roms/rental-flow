import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Calendar } from './calendar';

export const metadata: Metadata = { title: 'Calendar' };

export default function CalendarPage() {
  return (
    // The branch, the view, and the date shown live in the query string.
    <Suspense>
      <Calendar />
    </Suspense>
  );
}
