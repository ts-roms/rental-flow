'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AuthErrorCodes } from '@rentflow/types';
import { Alert, Button, Field, Input } from '@rentflow/ui';
import { opaqueTokenSchema, passwordSchema } from '@rentflow/validation';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AuthCard } from '@/components/auth-card';
import { InvalidLink } from '@/components/invalid-link';
import { PasswordRules } from '@/components/password-rules';
import { SubmitButton } from '@/components/submit-button';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { hasErrorCode, reportFormError } from '@/lib/errors';

const formSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'Enter the password again'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'The passwords do not match',
  });

export function ResetPassword() {
  const token = useSearchParams().get('token') ?? '';
  const [linkRejected, setLinkRejected] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isSubmitSuccessful },
  } = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: { password: '', confirmPassword: '' },
  });

  const onSubmit = handleSubmit(async ({ password }) => {
    try {
      await api.auth.resetPassword({ token, password });
    } catch (error) {
      if (hasErrorCode(error, AuthErrorCodes.TOKEN_INVALID)) setLinkRejected(true);
      else reportFormError(error, setError, { fields: ['password'] });
    }
  });

  if (linkRejected || !opaqueTokenSchema.safeParse(token).success) {
    return (
      <InvalidLink>
        Reset links work once and expire.{' '}
        <TextLink href="/forgot-password">Request a new reset link</TextLink>
      </InvalidLink>
    );
  }

  if (isSubmitSuccessful) {
    return (
      <AuthCard title="Password changed">
        <Alert variant="success">
          Your password has been changed. Sign in with the new password.
        </Alert>
        <Button asChild>
          <Link href="/login">Go to sign in</Link>
        </Button>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Choose a new password">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
        <Field label="New password" hint={<PasswordRules />} error={errors.password?.message}>
          {(control) => (
            <Input
              type="password"
              autoComplete="new-password"
              {...control}
              {...register('password')}
            />
          )}
        </Field>
        <Field label="Confirm new password" error={errors.confirmPassword?.message}>
          {(control) => (
            <Input
              type="password"
              autoComplete="new-password"
              {...control}
              {...register('confirmPassword')}
            />
          )}
        </Field>
        <SubmitButton pending={isSubmitting}>Change password</SubmitButton>
      </form>
    </AuthCard>
  );
}
