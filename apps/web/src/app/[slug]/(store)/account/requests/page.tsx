import type { Metadata } from 'next';
import { AccountRequests } from '@/components/store/account-requests';

export const metadata: Metadata = { title: 'Your requests' };

export default function AccountRequestsPage() {
  return <AccountRequests />;
}
