'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AuthErrorCodes } from '@rentflow/types';
import {
  Alert,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  Input,
} from '@rentflow/ui';
import { changePasswordSchema } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { PasswordRules } from '@/components/password-rules';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { reportFormError } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';

const formSchema = changePasswordSchema
  .and(z.object({ confirmPassword: z.string().min(1, 'Enter the new password again') }))
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'The passwords do not match',
  });

export function ChangePasswordForm() {
  const { user } = useSession();
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting, isSubmitSuccessful },
  } = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });

  const onSubmit = handleSubmit(async ({ currentPassword, newPassword }) => {
    try {
      await api.auth.changePassword({ currentPassword, newPassword });
      // Empties the fields but keeps the "submitted successfully" state that shows the message.
      reset(undefined, { keepIsSubmitSuccessful: true });
      await queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
    } catch (error) {
      reportFormError(error, setError, {
        fields: ['currentPassword', 'newPassword'],
        codes: { [AuthErrorCodes.INVALID_CREDENTIALS]: 'currentPassword' },
      });
    }
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Change password</CardTitle>
        <CardDescription>
          Changing your password signs out every other device you are signed in on.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="flex max-w-md flex-col gap-4">
          {isSubmitSuccessful && (
            <Alert variant="success">
              Your password has been changed. Your other devices were signed out.
            </Alert>
          )}
          {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
          {/* Lets password managers attach the new password to the right account. */}
          <input
            type="email"
            name="username"
            autoComplete="username"
            value={user.email}
            readOnly
            hidden
            aria-hidden="true"
          />
          <Field label="Current password" error={errors.currentPassword?.message}>
            {(control) => (
              <Input
                type="password"
                autoComplete="current-password"
                {...control}
                {...register('currentPassword')}
              />
            )}
          </Field>
          <Field label="New password" hint={<PasswordRules />} error={errors.newPassword?.message}>
            {(control) => (
              <Input
                type="password"
                autoComplete="new-password"
                {...control}
                {...register('newPassword')}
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
          <div>
            <SubmitButton pending={isSubmitting}>Change password</SubmitButton>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
