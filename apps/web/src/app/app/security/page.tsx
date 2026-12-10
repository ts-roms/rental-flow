import type { Metadata } from 'next';
import { PageHeader } from '@/components/page-header';
import { ChangePasswordForm } from '@/components/security/change-password-form';
import { SessionsCard } from '@/components/security/sessions-card';

export const metadata: Metadata = { title: 'Security' };

export default function SecurityPage() {
  return (
    <>
      <PageHeader title="Security" description="Where you are signed in, and your password." />
      <SessionsCard />
      <ChangePasswordForm />
    </>
  );
}
