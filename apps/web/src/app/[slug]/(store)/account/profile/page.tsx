import type { Metadata } from 'next';
import { AccountProfile } from '@/components/store/account-profile';

export const metadata: Metadata = { title: 'Your profile' };

export default function AccountProfilePage() {
  return <AccountProfile />;
}
