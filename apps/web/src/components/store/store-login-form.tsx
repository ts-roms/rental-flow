'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Field, Input, Skeleton } from '@rentflow/ui';
import { loginSchema } from '@rentflow/validation';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { AuthCard } from '@/components/auth-card';
import { SubmitButton } from '@/components/submit-button';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { reportFormError } from '@/lib/errors';
import { safeStorePath } from '@/lib/store';
import { useStore } from './store-context';

/** Where a store's sign-in pages continue to: the `next` path when it is inside this store. */
export function useStoreNext(): { next: string | null; target: string } {
  const { slug, href } = useStore();
  const next = useSearchParams().get('next');
  return { next, target: href(safeStorePath(slug, next)) };
}

/**
 * Wraps a store page meant for signed-out visitors. Someone who is (or has
 * just become) signed in is sent on to `target`.
 */
export function StoreGuestOnly({ target, children }: { target: string; children: ReactNode }) {
  const { status } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === 'authenticated') router.replace(target);
  }, [status, target, router]);

  return (
    <div className="mx-auto w-full max-w-md py-4">
      {status === 'loading' || status === 'authenticated' ? (
        <div role="status" aria-label="Loading" className="flex flex-col gap-3">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      ) : (
        children
      )}
    </div>
  );
}

export function StoreLoginForm() {
  const { info, href, appHref } = useStore();
  const { setSession } = useAuth();
  const { next, target } = useStoreNext();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });

  const onSubmit = handleSubmit(async (values) => {
    try {
      // StoreGuestOnly sees the new session and moves on to the requested page.
      setSession(await api.auth.login(values));
    } catch (error) {
      reportFormError(error, setError, { fields: ['email', 'password'] });
    }
  });

  const registerHref = `${href('/register')}${next ? `?next=${encodeURIComponent(next)}` : ''}`;

  return (
    <StoreGuestOnly target={target}>
      <AuthCard
        title={`Sign in to ${info.name}`}
        description="Use the email address and password of your account to book and to see your bookings."
        footer={
          <>
            No account yet? <TextLink href={registerHref}>Create one</TextLink>
          </>
        }
      >
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
          <Field label="Email" error={errors.email?.message}>
            {(control) => (
              <Input type="email" autoComplete="email" {...control} {...register('email')} />
            )}
          </Field>
          <Field label="Password" error={errors.password?.message}>
            {(control) => (
              <Input
                type="password"
                autoComplete="current-password"
                {...control}
                {...register('password')}
              />
            )}
          </Field>
          <SubmitButton pending={isSubmitting}>Sign in</SubmitButton>
          <p className="text-sm">
            <TextLink href={appHref('/forgot-password')}>Forgot your password?</TextLink>
          </p>
        </form>
      </AuthCard>
    </StoreGuestOnly>
  );
}
