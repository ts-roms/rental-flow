'use client';

import { Skeleton } from '@rentflow/ui';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { homePath, safeNextPath } from '@/lib/navigation';

/**
 * Wraps pages meant for signed-out visitors. Someone who is (or has just become)
 * signed in is sent on to the app, honouring a safe `next` path.
 */
export function GuestOnly({ children }: { children: ReactNode }) {
  const { status, session } = useAuth();
  const router = useRouter();
  const next = useSearchParams().get('next');

  useEffect(() => {
    if (status === 'authenticated') router.replace(safeNextPath(next, homePath(session)));
  }, [status, session, next, router]);

  if (status === 'loading' || status === 'authenticated') {
    return (
      <div role="status" aria-label="Loading" className="flex flex-col gap-3">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
  }
  // An unreachable API is reported by the form itself when it is submitted.
  return children;
}
