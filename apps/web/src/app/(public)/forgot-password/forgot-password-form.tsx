'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Field, Input } from '@rentflow/ui';
import { forgotPasswordSchema } from '@rentflow/validation';
import { useForm } from 'react-hook-form';
import { AuthCard } from '@/components/auth-card';
import { SubmitButton } from '@/components/submit-button';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { reportFormError } from '@/lib/errors';

export function ForgotPasswordForm() {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isSubmitSuccessful },
  } = useForm({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { email: '' } });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await api.auth.forgotPassword(values);
    } catch (error) {
      reportFormError(error, setError, { fields: ['email'] });
    }
  });

  const footer = (
    <>
      Remembered it? <TextLink href="/login">Back to sign in</TextLink>
    </>
  );

  if (isSubmitSuccessful) {
    return (
      <AuthCard title="Check your email" footer={footer}>
        {/* The same message whether or not the address has an account. */}
        <Alert variant="success">
          If an account exists for that address, we&apos;ve sent a reset link.
        </Alert>
        <p className="text-sm text-muted-foreground">
          The link works once and expires. If nothing arrives, check your spam folder.
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Reset your password"
      description="Enter your email address and we will send you a link to choose a new password."
      footer={footer}
    >
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
        <Field label="Email" error={errors.email?.message}>
          {(control) => (
            <Input type="email" autoComplete="email" {...control} {...register('email')} />
          )}
        </Field>
        <SubmitButton pending={isSubmitting}>Send reset link</SubmitButton>
      </form>
    </AuthCard>
  );
}
