'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AuthErrorCodes } from '@rentflow/types';
import { Alert, Button, Checkbox, Field, Input } from '@rentflow/ui';
import { UserPlus } from 'lucide-react';
import { customerRegisterSchema } from '@rentflow/validation';
import Link from 'next/link';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { AuthCard } from '@/components/auth-card';
import { PasswordRules } from '@/components/password-rules';
import { SubmitButton } from '@/components/submit-button';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { reportFormError } from '@/lib/errors';
import { useStore } from './store-context';
import { StoreAuthFrame, StoreGuestOnly, useStoreNext } from './store-login-form';
import { PasswordInput } from '@/components/password-input';

const FIELDS = ['firstName', 'lastName', 'email', 'phone', 'password', 'acceptTerms'] as const;

export function StoreRegisterForm() {
  const { slug, info, href } = useStore();
  const { setSession } = useAuth();
  const { next, target } = useStoreNext();
  const termsId = useId();
  /** The address the confirmation went to, once the account exists. */
  const [sentTo, setSentTo] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(customerRegisterSchema),
    defaultValues: { firstName: '', lastName: '', email: '', phone: '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const session = await api.store(slug).register(values);
      // Signing up also signs in. The confirmation message is shown before moving on.
      setSentTo(session.user.email);
      setSession(session);
    } catch (error) {
      reportFormError(error, setError, {
        fields: FIELDS,
        codes: { [AuthErrorCodes.EMAIL_TAKEN]: 'email' },
      });
    }
  });

  if (sentTo) {
    return (
      <StoreAuthFrame>
        <AuthCard title="Check your email">
          <Alert variant="success" title="Your account is ready">
            We sent a confirmation link to <span className="break-all font-medium">{sentTo}</span>.
            Open it to confirm your address: {info.name} needs that before your first booking.
          </Alert>
          <p className="text-sm text-muted-foreground">
            No email after a few minutes? Check your spam folder, or send the link again from your
            account page.
          </p>
          <Button asChild>
            <Link href={target}>Continue</Link>
          </Button>
        </AuthCard>
      </StoreAuthFrame>
    );
  }

  const loginHref = `${href('/login')}${next ? `?next=${encodeURIComponent(next)}` : ''}`;

  return (
    <StoreGuestOnly target={target}>
      <AuthCard
        title="Create an account"
        icon={<UserPlus />}
        description={`Book with ${info.name} and keep track of your bookings.`}
        footer={
          <>
            Already have an account? <TextLink href={loginHref}>Sign in</TextLink>
          </>
        }
      >
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name" error={errors.firstName?.message}>
              {(control) => (
                <Input autoComplete="given-name" {...control} {...register('firstName')} />
              )}
            </Field>
            <Field label="Last name" error={errors.lastName?.message}>
              {(control) => (
                <Input autoComplete="family-name" {...control} {...register('lastName')} />
              )}
            </Field>
          </div>
          <Field label="Email" error={errors.email?.message}>
            {(control) => (
              <Input type="email" autoComplete="email" {...control} {...register('email')} />
            )}
          </Field>
          <Field
            label="Phone number"
            hint="So the business can reach you about a booking."
            error={errors.phone?.message}
          >
            {(control) => (
              <Input type="tel" autoComplete="tel" {...control} {...register('phone')} />
            )}
          </Field>
          <Field label="Password" hint={<PasswordRules />} error={errors.password?.message}>
            {(control) => (
              <PasswordInput autoComplete="new-password" {...control} {...register('password')} />
            )}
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
                I agree that my details are shared with {info.name} to handle my bookings, and I
                accept their{' '}
                <TextLink href={`${href('/')}#policies`} target="_blank">
                  policies (opens in a new tab)
                </TextLink>
                .
              </label>
            </div>
            {errors.acceptTerms?.message && (
              <p id={`${termsId}-error`} className="text-xs font-medium text-destructive">
                {errors.acceptTerms.message}
              </p>
            )}
          </div>
          <SubmitButton pending={isSubmitting}>Create account</SubmitButton>
        </form>
      </AuthCard>
    </StoreGuestOnly>
  );
}
