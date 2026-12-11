import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { NewBooking } from './new-booking';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'New booking' };

export default function NewBookingPage() {
  return (
    <>
      <PageHeader
        parents={[{ href: '/app/bookings', label: 'Bookings' }]}
        title="New booking"
        description="Book for a customer who called, wrote, or walked in. The units are set aside the moment the booking is made."
      />
      <RequirePermission permission="bookings.create">
        {/* The customer, branch, product, unit, and period can be prefilled through the query string. */}
        <Suspense fallback={<PageSkeleton />}>
          <NewBooking />
        </Suspense>
      </RequirePermission>
    </>
  );
}
