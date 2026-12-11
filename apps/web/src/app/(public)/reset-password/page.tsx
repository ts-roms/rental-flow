import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ResetPassword } from './reset-password';
import { FormSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Choose a new password' };

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <ResetPassword />
    </Suspense>
  );
}
