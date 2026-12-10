'use client';

import { Alert, Button, Spinner } from '@rentflow/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useAuth } from '@/lib/auth';
import { homePath } from '@/lib/navigation';

/** The site root has no content of its own: it opens the app or the sign-in page. */
export function HomeRedirect() {
  const { status, session, refresh } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === 'authenticated') router.replace(homePath(session));
    if (status === 'unauthenticated') router.replace('/login');
  }, [status, session, router]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-4">
      {status === 'error' ? (
        <>
          <Alert variant="danger" title="RentFlow could not be reached">
            Check your connection and try again.
          </Alert>
          <div className="flex gap-2">
            <Button onClick={refresh}>Try again</Button>
            <Button asChild variant="outline">
              <Link href="/status">System status</Link>
            </Button>
          </div>
        </>
      ) : (
        <p role="status" className="flex items-center justify-center gap-2 text-sm">
          <Spinner />
          Loading RentFlow…
        </p>
      )}
    </main>
  );
}
