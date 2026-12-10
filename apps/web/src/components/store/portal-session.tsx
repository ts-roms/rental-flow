'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { PortalSession } from '@rentflow/types';
import { Alert, Button, Checkbox, Field, Input, Spinner, useToast } from '@rentflow/ui';
import { customerJoinSchema } from '@rentflow/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import Link from 'next/link';
import { useId } from 'react';
import { useForm } from 'react-hook-form';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage, reportFormError } from '@/lib/errors';
import { portalKeys } from '@/lib/store-keys';
import { useStore } from './store-context';

/** Who is signed in, as this business knows them. Ask only once someone is signed in. */
export function usePortalSession({ enabled }: { enabled: boolean }) {
  const { slug } = useStore();
  return useQuery({
    queryKey: portalKeys.session(slug),
    queryFn: ({ signal }) => api.portal(slug).session({ signal }),
    enabled,
  });
}

/**
 * For someone who has a RentFlow sign-in but is new to this business: the
 * phone number the business needs, and agreement to share their details.
 */
export function JoinForm() {
  const { slug, info, href } = useStore();
  const queryClient = useQueryClient();
  const termsId = useId();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(customerJoinSchema), defaultValues: { phone: '' } });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const session = await api.portal(slug).join(values);
      queryClient.setQueryData(portalKeys.session(slug), session);
      await queryClient.invalidateQueries({ queryKey: portalKeys.all(slug) });
    } catch (error) {
      reportFormError(error, setError, { fields: ['phone', 'acceptTerms'] });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-md flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold">Add your phone number to book with {info.name}</h2>
        <p className="text-sm text-muted-foreground">
          You are signed in, but {info.name} does not know you yet. They need a number to reach you
          about your bookings.
        </p>
      </div>
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <Field label="Phone number" error={errors.phone?.message}>
        {(control) => <Input type="tel" autoComplete="tel" {...control} {...register('phone')} />}
      </Field>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-start gap-3">
          <Checkbox
            id={termsId}
            className="mt-0.5"
            aria-invalid={Boolean(errors.acceptTerms)}
            aria-describedby={errors.acceptTerms ? `${termsId}-error` : undefined}
            {...register('acceptTerms')}
          />
          <label htmlFor={termsId} className="text-sm">
            I agree that my name, email address and phone number are shared with {info.name} to
            handle my bookings, and I accept their{' '}
            <Link
              href={`${href('/')}#policies`}
              target="_blank"
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              policies (opens in a new tab)
            </Link>
            .
          </label>
        </div>
        {errors.acceptTerms?.message && (
          <p id={`${termsId}-error`} className="text-xs font-medium text-destructive">
            {errors.acceptTerms.message}
          </p>
        )}
      </div>
      <div>
        <SubmitButton pending={isSubmitting}>Continue</SubmitButton>
      </div>
    </form>
  );
}

/** Explains that the email address must be confirmed, and sends the link again on request. */
export function VerifyEmailPrompt({ session }: { session: PortalSession }) {
  const { slug, info } = useStore();
  const { refresh } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const resend = useMutation({
    mutationFn: () => api.portal(slug).resendVerification(),
    onSuccess: () =>
      toast({
        variant: 'success',
        title: 'Confirmation email sent',
        description: `Open the link we sent to ${session.user.email}.`,
      }),
    onError: (error) =>
      toast({
        variant: 'error',
        title: 'The email could not be sent',
        description: errorMessage(error),
      }),
  });
  const recheck = useMutation({
    mutationFn: async () => {
      refresh();
      await queryClient.invalidateQueries({ queryKey: portalKeys.session(slug) });
    },
  });

  return (
    <Alert variant="warning" title="Confirm your email address">
      <p>
        {session.join === 'VERIFY_EMAIL'
          ? `${info.name} already has a customer record with ${session.user.email}. Confirm that the address is yours to see it and to book.`
          : `We sent a link to ${session.user.email}. Open it to confirm the address before you book.`}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => resend.mutate()}
          disabled={resend.isPending}
        >
          {resend.isPending && <Spinner />}
          Send the link again
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => recheck.mutate()}
          disabled={recheck.isPending}
        >
          {recheck.isPending && <Spinner />}I have confirmed it
        </Button>
      </div>
    </Alert>
  );
}

/**
 * What stands between the signed-in person and booking, if anything: joining
 * the business, confirming the email address, or a reason given by the
 * business. Null when they can book.
 */
export function bookingBlocker(session: PortalSession): 'join' | 'verify' | 'reason' | null {
  if (session.join === 'NEW') return 'join';
  if (session.join === 'VERIFY_EMAIL' || !session.user.emailVerified) return 'verify';
  return session.cannotBookReason ? 'reason' : null;
}

/** Ends the session and returns to the store's home page. */
export function StoreSignOutButton() {
  const { href } = useStore();
  const { signOut } = useAuth();
  const { toast } = useToast();
  const logout = useMutation({
    mutationFn: signOut,
    // A full page load guarantees nothing from the ended session stays in memory.
    onSuccess: () => window.location.assign(href('/')),
    onError: (error) =>
      toast({ variant: 'error', title: 'Could not sign out', description: errorMessage(error) }),
  });
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => logout.mutate()}
      disabled={logout.isPending || logout.isSuccess}
    >
      {logout.isPending ? <Spinner /> : <LogOut aria-hidden="true" />}
      Sign out
    </Button>
  );
}
