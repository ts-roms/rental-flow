import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AcceptInvite } from './accept-invite';
import { FormSkeleton } from '@/components/page-skeleton';

export const metadata: Metadata = { title: 'Accept your invitation' };

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <AcceptInvite />
    </Suspense>
  );
}
