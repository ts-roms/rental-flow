import type { Metadata } from 'next';
import { AccountDashboard } from '@/components/store/account-dashboard';

export const metadata: Metadata = { title: 'Your account' };

export default function AccountPage() {
  return <AccountDashboard />;
}
