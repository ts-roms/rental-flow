import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GuestOnly } from '@/components/guest-only';
import { LoginForm } from './login-form';
import { FormSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Sign in' };

export default function LoginPage() {
  return (
    // GuestOnly reads the query string, which needs a Suspense boundary during prerendering.
    <Suspense fallback={<FormSkeleton />}>
      <GuestOnly>
        <LoginForm />
      </GuestOnly>
    </Suspense>
  );
}
