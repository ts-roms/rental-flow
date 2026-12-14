import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { AuditLog } from './audit-log';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Audit log' };

export default function AuditPage() {
  return (
    <>
      <PageHeader
        title="Audit log"
        description="A record of the changes made in this business: who made each one, when, and to what."
      />
      <RequirePermission permission="audit.read">
        {/* The log keeps its page and filter in the query string. */}
        <Suspense fallback={<PageSkeleton />}>
          <AuditLog />
        </Suspense>
      </RequirePermission>
    </>
  );
}
