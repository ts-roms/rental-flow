'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { adminHome } from '@/components/admin-shell/admin-nav-items';
import { PageSkeleton } from '@/components/page-skeleton';
import { useSession } from '@/lib/auth';
import { Dashboard } from './dashboard';

/**
 * The dashboard counts businesses, subscriptions and invoices across the
 * hosted service. A self-hosted installation has one business and a licence,
 * so its administration opens on the licence.
 */
export function AdminHome() {
  const router = useRouter();
  const { mode } = useSession().deployment;
  const onPremises = mode === 'onprem';

  useEffect(() => {
    if (onPremises) router.replace(adminHome(mode));
  }, [onPremises, mode, router]);

  return onPremises ? <PageSkeleton /> : <Dashboard />;
}
