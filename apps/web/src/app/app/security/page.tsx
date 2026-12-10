import type { Metadata } from 'next';
import { PageHeader } from '@/components/page-header';
import { ChangePasswordForm } from './change-password-form';
import { SessionsCard } from './sessions-card';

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
