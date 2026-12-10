import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AdminShell } from '@/components/admin-shell/admin-shell';

export const metadata: Metadata = {
  title: { default: 'Platform', template: '%s · RentFlow Platform' },
  robots: { index: false },
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
