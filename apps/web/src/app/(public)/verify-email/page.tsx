import type { Metadata } from 'next';
import { Suspense } from 'react';
import { VerifyEmail } from './verify-email';
import { FormSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Verify your email' };

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <VerifyEmail />
    </Suspense>
  );
}
