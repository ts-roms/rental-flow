import type { Metadata } from 'next';
import { ADMIN_ROOT } from '@/components/admin-shell/admin-nav-items';
import { AppearanceCard } from '@/components/appearance-card';
import { PageHeader } from '@/components/page-header';
import { PlatformSettingsCard } from './platform-settings';

export const metadata: Metadata = { title: 'Settings' };

export default function PlatformSettingsPage() {
  return (
    <>
      <PageHeader
        root={ADMIN_ROOT}
        title="Platform settings"
        description="Rules that apply to every business on RentFlow."
      />
      <PlatformSettingsCard />
      <AppearanceCard />
    </>
  );
}
