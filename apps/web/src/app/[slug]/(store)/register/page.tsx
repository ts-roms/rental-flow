import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StoreRegisterForm } from '@/components/store/store-register-form';
import { storeMetadata } from '@/lib/store-server';
import { FormSkeleton } from '@/components/page-skeleton';

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return storeMetadata(slug, '/register', { title: 'Create an account', noindex: true });
}

export default function StoreRegisterPage() {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <StoreRegisterForm />
    </Suspense>
  );
}
