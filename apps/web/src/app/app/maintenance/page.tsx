import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Maintenance } from './maintenance';

export const metadata: Metadata = { title: 'Maintenance' };

export default function MaintenancePage() {
  return (
    // The open tab, page, and filters are kept in the query string.
    <Suspense>
      <Maintenance />
    </Suspense>
  );
}
