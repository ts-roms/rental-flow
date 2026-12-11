import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GuestOnly } from '@/components/guest-only';
import { ForgotPasswordForm } from './forgot-password-form';
import { FormSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Reset your password' };

export default function ForgotPasswordPage() {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <GuestOnly>
        <ForgotPasswordForm />
      </GuestOnly>
    </Suspense>
  );
}
