import type { Metadata } from 'next';
import { ADMIN_ROOT } from '@/components/admin-shell/admin-nav-items';
import { PageHeader } from '@/components/page-header';
import { LicencePage } from './licence';

export const metadata: Metadata = { title: 'Licence' };

export default function AdminLicencePage() {
  return (
    <>
      <PageHeader
        root={ADMIN_ROOT}
        title="Licence"
        description="What this installation is licensed for, and installing a new licence file."
      />
      <LicencePage />
    </>
  );
}
