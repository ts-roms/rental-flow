import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StoreLoginForm } from '@/components/store/store-login-form';
import { storeMetadata } from '@/lib/store-server';
import { FormSkeleton } from '@/components/page-skeleton';

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return storeMetadata(slug, '/login', { title: 'Sign in', noindex: true });
}

export default function StoreLoginPage() {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <StoreLoginForm />
    </Suspense>
  );
}
