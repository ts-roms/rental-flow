import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GuestOnly } from '@/components/guest-only';
import { RegisterForm } from './register-form';
import { FormSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Create your account' };

export default function RegisterPage() {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <GuestOnly>
        <RegisterForm />
      </GuestOnly>
    </Suspense>
  );
}
