'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AuthErrorCodes } from '@rentflow/types';
import { Alert, Field, Input } from '@rentflow/ui';
import { registerSchema } from '@rentflow/validation';
import { useForm } from 'react-hook-form';
import { AuthCard } from '@/components/auth-card';
import { PasswordRules } from '@/components/password-rules';
import { SubmitButton } from '@/components/submit-button';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { reportFormError } from '@/lib/errors';

const FIELDS = ['businessName', 'firstName', 'lastName', 'email', 'password'] as const;

export function RegisterForm() {
  const { setSession } = useAuth();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: { businessName: '', firstName: '', lastName: '', email: '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      // GuestOnly sees the new session and opens the app.
      setSession(await api.auth.register(values));
    } catch (error) {
      reportFormError(error, setError, {
        fields: FIELDS,
        codes: { [AuthErrorCodes.EMAIL_TAKEN]: 'email' },
      });
    }
  });

  return (
    <AuthCard
      title="Create your business account"
      description="Set up RentFlow for your rental business. You will be its owner."
      footer={
        <>
          Already have an account? <TextLink href="/login">Sign in</TextLink>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
        <Field label="Business name" error={errors.businessName?.message}>
          {(control) => (
            <Input autoComplete="organization" {...control} {...register('businessName')} />
          )}
        </Field>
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
        <Field label="Password" hint={<PasswordRules />} error={errors.password?.message}>
          {(control) => (
            <Input
              type="password"
              autoComplete="new-password"
              {...control}
              {...register('password')}
            />
          )}
        </Field>
        <SubmitButton pending={isSubmitting}>Create account</SubmitButton>
      </form>
    </AuthCard>
  );
}
