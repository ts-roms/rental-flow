'use client';

import type { AuthContext } from '@rentflow/types';
import { Alert, Button, Skeleton } from '@rentflow/ui';
import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { loginPath } from '@/lib/navigation';

export function ShellSkeleton() {
  return (
    <div role="status" aria-label="Loading RentFlow" className="flex min-h-dvh">
      <div className="hidden w-60 flex-col gap-3 border-r border-border p-4 lg:flex">
        <Skeleton className="h-7 w-28" />
        <Skeleton className="mt-4 h-8 w-full" />
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
      </div>
      <div className="flex flex-1 flex-col">
        <div className="flex h-14 items-center justify-between border-b border-border px-5">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-8 w-24" />
        </div>
        <div className="flex flex-col gap-4 p-5">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-40 w-full" />
        </div>
      </div>
    </div>
  );
}

/**
 * Guards a signed-in area: shows a skeleton while the session loads, sends
 * signed-out visitors to sign in, and renders its children with the session.
 */
export function SessionGate({ children }: { children: (session: AuthContext) => ReactNode }) {
  const { session, status, refresh } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.replace(loginPath(window.location.pathname + window.location.search));
    }
  }, [status, router]);

  if (status === 'error') {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-4">
        <Alert variant="danger" title="RentFlow could not be reached">
          Your session could not be checked. Check your connection and try again.
        </Alert>
        <div>
          <Button onClick={refresh}>Try again</Button>
        </div>
      </main>
    );
  }

  if (!session) return <ShellSkeleton />;
  return children(session);
}
