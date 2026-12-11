import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ADMIN_ROOT } from '@/components/admin-shell/admin-nav-items';
import { PageHeader } from '@/components/page-header';
import { Invoices } from './invoices';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Invoices' };

export default function InvoicesPage() {
  return (
    <>
      <PageHeader
        root={ADMIN_ROOT}
        title="Invoices"
        description="Subscription invoices across every business."
      />
      {/* The list keeps its page and filters in the query string. */}
      <Suspense fallback={<PageSkeleton />}>
        <Invoices />
      </Suspense>
    </>
  );
}
