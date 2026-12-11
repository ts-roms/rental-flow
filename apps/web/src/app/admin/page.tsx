import type { Metadata } from 'next';
import { AdminHome } from './admin-home';

export const metadata: Metadata = { title: 'Dashboard' };

export default function AdminDashboardPage() {
  return <AdminHome />;
}
