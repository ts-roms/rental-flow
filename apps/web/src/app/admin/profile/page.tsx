import type { Metadata } from 'next';
import { ADMIN_ROOT } from '@/components/admin-shell/admin-nav-items';
import { PageHeader } from '@/components/page-header';
import { ProfileView } from '@/components/profile/profile-view';
import { ChangePasswordForm } from '@/components/security/change-password-form';
import { SessionsCard } from '@/components/security/sessions-card';

export const metadata: Metadata = { title: 'My Profile' };

export default function AdminProfilePage() {
  return (
    <>
      <PageHeader
        root={ADMIN_ROOT}
        title="My Profile"
        description="Your name, the email address you sign in with, your password, and where you are signed in."
      />
      <ProfileView />
      <SessionsCard />
      <ChangePasswordForm />
    </>
  );
}
