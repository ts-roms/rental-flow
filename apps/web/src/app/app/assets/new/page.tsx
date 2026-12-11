import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { NewAsset } from './new-asset';
import { PageSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Register asset' };

export default function NewAssetPage() {
  return (
    <>
      <PageHeader
        parents={[{ href: '/app/assets', label: 'Assets' }]}
        title="Register asset"
        description="One physical item that is tracked on its own, such as a single car or dress."
      />
      <RequirePermission permission="inventory.manage">
        {/* The product can be preselected through the query string. */}
        <Suspense fallback={<PageSkeleton />}>
          <NewAsset />
        </Suspense>
      </RequirePermission>
    </>
  );
}
