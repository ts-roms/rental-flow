import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GuestOnly } from '@/components/guest-only';
import { RegisterForm } from './register-form';

export const metadata: Metadata = { title: 'Create your account' };

export default function RegisterPage() {
  return (
    <Suspense>
      <GuestOnly>
        <RegisterForm />
      </GuestOnly>
    </Suspense>
  );
}
