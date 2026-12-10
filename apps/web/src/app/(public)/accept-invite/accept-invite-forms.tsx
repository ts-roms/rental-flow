'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AuthErrorCodes } from '@rentflow/types';
import { Alert, Field, Input } from '@rentflow/ui';
import { passwordSchema, type AcceptInvitationInput } from '@rentflow/validation';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { PasswordRules } from '@/components/password-rules';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { reportFormError } from '@/lib/errors';
import { APP_HOME } from '@/lib/navigation';

interface FormProps {
  token: string;
  /** The invited address, announced to password managers as the account name. */
  email: string;
}

/** Accepts the invitation, signs the person in, and opens the app. */
function useAcceptInvitation() {
  const { setSession } = useAuth();
  const router = useRouter();
  return useCallback(
    async (input: AcceptInvitationInput) => {
      setSession(await api.auth.acceptInvitation(input));
      router.replace(APP_HOME);
    },
    [setSession, router],
  );
}

/** Lets password managers pair the password with the invited address. */
function AccountNameField({ email }: { email: string }) {
  return (
    <input
      type="email"
      name="username"
      autoComplete="username"
      value={email}
      readOnly
      hidden
      aria-hidden="true"
    />
  );
}

const existingAccountSchema = z.object({
  password: z.string().min(1, 'Enter your password'),
});

export function ExistingAccountForm({ token, email }: FormProps) {
  const accept = useAcceptInvitation();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(existingAccountSchema), defaultValues: { password: '' } });

  const onSubmit = handleSubmit(async ({ password }) => {
    try {
      await accept({ token, password });
    } catch (error) {
      reportFormError(error, setError, {
        fields: ['password'],
        codes: { [AuthErrorCodes.INVALID_CREDENTIALS]: 'password' },
      });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <AccountNameField email={email} />
      <Field
        label="Password for your existing account"
        hint="This email address already has a RentFlow account. Enter its password to join."
        error={errors.password?.message}
      >
        {(control) => (
          <Input
            type="password"
            autoComplete="current-password"
            {...control}
            {...register('password')}
          />
        )}
      </Field>
      <SubmitButton pending={isSubmitting}>Accept invitation</SubmitButton>
    </form>
  );
}

const personName = z.string().trim().min(1, 'Required').max(80);

const newAccountSchema = z.object({
  firstName: personName,
  lastName: personName,
  password: passwordSchema,
});

export function NewAccountForm({ token, email }: FormProps) {
  const accept = useAcceptInvitation();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(newAccountSchema),
    defaultValues: { firstName: '', lastName: '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await accept({ token, ...values });
    } catch (error) {
      reportFormError(error, setError, { fields: ['firstName', 'lastName', 'password'] });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <AccountNameField email={email} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="First name" error={errors.firstName?.message}>
          {(control) => <Input autoComplete="given-name" {...control} {...register('firstName')} />}
        </Field>
        <Field label="Last name" error={errors.lastName?.message}>
          {(control) => <Input autoComplete="family-name" {...control} {...register('lastName')} />}
        </Field>
      </div>
      <Field label="Choose a password" hint={<PasswordRules />} error={errors.password?.message}>
        {(control) => (
          <Input
            type="password"
            autoComplete="new-password"
            {...control}
            {...register('password')}
          />
        )}
      </Field>
      <SubmitButton pending={isSubmitting}>Create account and join</SubmitButton>
    </form>
  );
}
