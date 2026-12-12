'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Field, Input } from '@rentflow/ui';
import { loginSchema } from '@rentflow/validation';
import { LogIn } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { AuthCard } from '@/components/auth-card';
import { SubmitButton } from '@/components/submit-button';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useDeploymentMode } from '@/lib/deployment';
import { reportFormError } from '@/lib/errors';
import { PasswordInput } from '@/components/password-input';

export function LoginForm() {
  const { setSession } = useAuth();
  const mode = useDeploymentMode();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });

  const onSubmit = handleSubmit(async (values) => {
    try {
      // GuestOnly sees the new session and moves on to the requested page.
      setSession(await api.auth.login(values));
    } catch (error) {
      reportFormError(error, setError, { fields: ['email', 'password'] });
    }
  });

  return (
    <AuthCard
      title="Welcome back"
      icon={<LogIn />}
      description="Use the email address and password for your RentFlow account."
      footer={
        // A self-hosted installation serves one business; nobody signs up there.
        mode === 'cloud' && (
          <>
            New to RentFlow? <TextLink href="/register">Create a business account</TextLink>
          </>
        )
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
            <PasswordInput autoComplete="current-password" {...control} {...register('password')} />
          )}
        </Field>
        <SubmitButton pending={isSubmitting} className="w-full">
          Sign in
        </SubmitButton>
        <p className="text-center text-sm">
          <TextLink href="/forgot-password">Forgot your password?</TextLink>
        </p>
      </form>
    </AuthCard>
  );
}
