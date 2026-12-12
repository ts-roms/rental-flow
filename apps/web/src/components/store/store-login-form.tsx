'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Field, Input, Skeleton } from '@rentflow/ui';
import { loginSchema } from '@rentflow/validation';
import { CalendarCheck, ClipboardList, LogIn, MessageCircle } from 'lucide-react';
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
import { StoreMark } from './store-ui';
import { PasswordInput } from '@/components/password-input';

/** Where a store's sign-in pages continue to: the `next` path when it is inside this store. */
export function useStoreNext(): { next: string | null; target: string } {
  const { slug, href } = useStore();
  const next = useSearchParams().get('next');
  return { next, target: href(safeStorePath(slug, next)) };
}

/**
 * The frame of the store's sign-in pages: the form on one side and, from
 * laptop width up, a panel about the business on the other.
 */
export function StoreAuthFrame({ children }: { children: ReactNode }) {
  const { info } = useStore();
  const contact = info.contactPhone || info.contactEmail;
  const points = [
    {
      icon: CalendarCheck,
      title: info.onlineBooking ? 'Book online' : 'See what is free',
      body: info.onlineBooking
        ? 'Choose a time, see the full price, and send your booking.'
        : 'Check availability and the full price for the time you need.',
    },
    {
      icon: ClipboardList,
      title: 'Follow your bookings',
      body: 'Status, payments, agreements and your requests in one place.',
    },
    ...(contact
      ? [{ icon: MessageCircle, title: 'Questions?', body: `Reach ${info.name} at ${contact}.` }]
      : []),
  ];
  return (
    <div className="mx-auto grid w-full max-w-4xl overflow-hidden rounded-3xl border border-border bg-card shadow-raised lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside
        aria-label={`About ${info.name}`}
        className="relative isolate hidden flex-col gap-10 overflow-hidden bg-sidebar p-10 text-sidebar-foreground lg:flex"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-32 -top-32 -z-10 size-80 rounded-full bg-sidebar-marker/25 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-40 -left-24 -z-10 size-80 rounded-full bg-sidebar-accent/60 blur-3xl"
        />
        <div className="flex min-w-0 items-center gap-3">
          <StoreMark name={info.name} logoPath={info.logoPath} className="size-11 text-base" />
          <p className="min-w-0 break-words text-xl font-bold tracking-tight">{info.name}</p>
        </div>
        {info.tagline && (
          <p className="text-2xl font-bold leading-tight tracking-tight text-balance">
            {info.tagline}
          </p>
        )}
        <ul className="mt-auto flex flex-col gap-5">
          {points.map(({ icon: Icon, title, body }) => (
            <li key={title} className="flex gap-4">
              <span
                aria-hidden="true"
                className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/10"
              >
                <Icon className="size-5" />
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="font-semibold">{title}</span>
                <span className="break-words text-sm text-sidebar-muted">{body}</span>
              </span>
            </li>
          ))}
        </ul>
      </aside>
      {/* Inside this frame the form stands without its own card. */}
      <div className="flex min-w-0 flex-col justify-center gap-2 p-2 sm:p-6 lg:p-8 [&_[data-auth-card]]:border-0 [&_[data-auth-card]]:bg-transparent [&_[data-auth-card]]:shadow-none [&_[data-auth-card]_h1]:text-2xl [&_[data-auth-card]_h1]:font-bold">
        <div className="flex min-w-0 items-center gap-3 px-5 pt-5 lg:hidden">
          <StoreMark name={info.name} logoPath={info.logoPath} />
          <p className="min-w-0 truncate font-bold tracking-tight">{info.name}</p>
        </div>
        {children}
      </div>
    </div>
  );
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
    <StoreAuthFrame>
      {status === 'loading' || status === 'authenticated' ? (
        <div role="status" aria-label="Loading" className="flex flex-col gap-3 p-5">
          <Skeleton className="h-7 w-2/3" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      ) : (
        children
      )}
    </StoreAuthFrame>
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
        icon={<LogIn />}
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
              <PasswordInput
                autoComplete="current-password"
                {...control}
                {...register('password')}
              />
            )}
          </Field>
          <SubmitButton pending={isSubmitting} className="w-full">
            Sign in
          </SubmitButton>
          <p className="text-center text-sm">
            <TextLink href={appHref('/forgot-password')}>Forgot your password?</TextLink>
          </p>
        </form>
      </AuthCard>
    </StoreGuestOnly>
  );
}
