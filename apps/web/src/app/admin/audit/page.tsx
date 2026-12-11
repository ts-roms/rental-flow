import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ADMIN_ROOT } from '@/components/admin-shell/admin-nav-items';
import { PageHeader } from '@/components/page-header';
import { PlatformAuditLog } from './platform-audit-log';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Audit log' };

export default function PlatformAuditPage() {
  return (
    <>
      <PageHeader
        root={ADMIN_ROOT}
        title="Audit log"
        description="A record of sign-ins and changes across every business and the platform."
      />
      {/* The log keeps its page and filter in the query string. */}
      <Suspense fallback={<PageSkeleton />}>
        <PlatformAuditLog />
      </Suspense>
    </>
  );
}
