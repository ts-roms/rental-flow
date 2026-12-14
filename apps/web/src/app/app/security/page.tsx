import type { Metadata } from 'next';
import { PageHeader } from '@/components/page-header';
import { ChangePasswordForm } from '@/components/security/change-password-form';
import { SecuritySummary } from '@/components/security/security-summary';
import { SessionsCard } from '@/components/security/sessions-card';

export const metadata: Metadata = { title: 'Security' };

export default function SecurityPage() {
  return (
    <>
      <PageHeader title="Security" description="Where you are signed in, and your password." />
      <SecuritySummary />
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <SessionsCard />
        <ChangePasswordForm />
      </div>
    </>
  );
}
