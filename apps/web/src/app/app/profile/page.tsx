import type { Metadata } from 'next';
import { PageHeader } from '@/components/page-header';
import { ProfileView } from '@/components/profile/profile-view';

export const metadata: Metadata = { title: 'My Profile' };

export default function ProfilePage() {
  return (
    <>
      <PageHeader
        title="My Profile"
        description="Your name, the email address you sign in with, and what you can do here."
      />
      <ProfileView securityHref="/app/security" />
    </>
  );
}
