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
      <div className="hidden w-64 flex-col gap-3 bg-sidebar p-5 lg:flex">
        <div className="flex items-center gap-3">
          <div className="size-9 rounded-xl bg-white/10" />
          <div className="h-5 w-24 rounded-md bg-white/10" />
        </div>
        <div className="mt-6 h-8 w-full rounded-lg bg-white/10" />
        <div className="h-8 w-full rounded-lg bg-white/5" />
        <div className="h-8 w-full rounded-lg bg-white/5" />
        <div className="h-8 w-full rounded-lg bg-white/5" />
      </div>
      <div className="flex flex-1 flex-col">
        <div className="flex h-16 items-center justify-between gap-4 border-b border-border bg-card px-6">
          <Skeleton className="h-10 w-full max-w-md rounded-xl" />
          <Skeleton className="h-10 w-40 rounded-xl" />
        </div>
        <div className="flex w-full flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
          <Skeleton className="h-9 w-64" />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-24 rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-72 w-full rounded-xl" />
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
