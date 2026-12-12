'use client';

import { Button } from '@rentflow/ui';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth';
import { useOnPremises } from '@/lib/deployment';
import { homePath } from '@/lib/navigation';

/**
 * The header's way in: the app for someone already signed in, otherwise
 * sign-in and, on the hosted service, sign-up. Until the session is known it
 * offers the latter, which themselves send a signed-in person on to the app.
 */
export function AccountLinks() {
  const { status, session } = useAuth();
  const onPremises = useOnPremises();
  if (status === 'authenticated') {
    return (
      <Button asChild>
        <Link href={homePath(session)}>
          Open the app
          <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
    );
  }
  if (onPremises) {
    return (
      <Button asChild>
        <Link href="/login">Sign in</Link>
      </Button>
    );
  }
  return (
    <>
      <Button asChild variant="ghost" className="hidden sm:inline-flex">
        <Link href="/login">Sign in</Link>
      </Button>
      <Button asChild className="max-sm:hidden">
        <Link href="/register">Get started</Link>
      </Button>
    </>
  );
}
