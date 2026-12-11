import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AppShell } from '@/components/app-shell/app-shell';

// Installable from the staff app only: a business's public site is not "RentFlow".
export const metadata: Metadata = { robots: { index: false }, manifest: '/site.webmanifest' };

export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
