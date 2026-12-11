import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ADMIN_ROOT } from '@/components/admin-shell/admin-nav-items';
import { PageHeader } from '@/components/page-header';
import { TenantsList } from './tenants-list';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Tenants' };

export default function TenantsPage() {
  return (
    <>
      <PageHeader
        root={ADMIN_ROOT}
        title="Tenants"
        description="Every business registered on RentFlow."
      />
      {/* The list keeps its page, search, and status in the query string. */}
      <Suspense fallback={<PageSkeleton />}>
        <TenantsList />
      </Suspense>
    </>
  );
}
