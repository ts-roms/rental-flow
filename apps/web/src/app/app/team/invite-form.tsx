'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { coversPermissions } from '@rentflow/types';
import {
  Alert,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  Input,
  Select,
  useToast,
} from '@rentflow/ui';
import { createInvitationSchema } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { Send, UserPlus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { errorMessage, reportFormError } from '@/lib/errors';
import { useRoles } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';

// Same rules as the API, with a message that suits an unselected dropdown.
const formSchema = createInvitationSchema.extend({ roleId: z.uuid('Select a role') });

export function InviteForm() {
  const session = useSession();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const roles = useRoles();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(formSchema), defaultValues: { email: '', roleId: '' } });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const invitation = await api.invitations.create(values);
      reset();
      toast({ title: 'Invitation sent', description: invitation.email });
      await queryClient.invalidateQueries({ queryKey: queryKeys.invitations });
    } catch (error) {
      reportFormError(error, setError, { fields: ['email', 'roleId'] });
    }
  });

  return (
    <Card>
      <CardHeader className="flex flex-row items-start gap-3 space-y-0">
        <span
          aria-hidden="true"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"
        >
          <UserPlus className="size-5" />
        </span>
        <div className="flex flex-col gap-0.5">
          <CardTitle>Invite a person</CardTitle>
          <CardDescription>
            They receive an email with a link to join this business in the role you choose.
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
          {roles.isError && (
            <Alert variant="danger" title="We could not load the roles">
              {errorMessage(roles.error)}
            </Alert>
          )}
          <div className="flex flex-col gap-4">
            <Field label="Email" error={errors.email?.message}>
              {(control) => (
                <Input type="email" autoComplete="off" {...control} {...register('email')} />
              )}
            </Field>
            <Field label="Role" error={errors.roleId?.message}>
              {(control) => (
                <Select {...control} disabled={!roles.data} {...register('roleId')}>
                  <option value="">{roles.isPending ? 'Loading roles…' : 'Select a role'}</option>
                  {roles.data?.map((role) => (
                    <option
                      key={role.id}
                      value={role.id}
                      disabled={!coversPermissions(session.permissions, role.permissions)}
                    >
                      {role.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <SubmitButton pending={isSubmitting} disabled={!roles.data} className="w-full">
              {!isSubmitting && <Send aria-hidden="true" />}
              Send invitation
            </SubmitButton>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
