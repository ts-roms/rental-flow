'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  Input,
  Spinner,
  useToast,
} from '@rentflow/ui';
import { updateProfileSchema } from '@rentflow/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { displayNameOf } from '@/components/app-shell/account-menu';
import { Avatar } from '@/components/avatar';
import { TenantStatusBadge } from '@/components/billing/status-badges';
import { Detail, DetailList } from '@/components/detail-list';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { errorMessage, reportFormError } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';

function ResendConfirmation() {
  const resend = useMutation({ mutationFn: () => api.auth.resendVerification() });
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        variant="outline"
        size="sm"
        onClick={() => resend.mutate()}
        disabled={resend.isPending}
      >
        {resend.isPending && <Spinner />}
        Resend confirmation email
      </Button>
      {resend.isSuccess && (
        <span role="status" className="text-sm font-medium text-success">
          Sent. Check your inbox.
        </span>
      )}
      {resend.isError && (
        <span role="alert" className="text-sm font-medium text-destructive">
          {errorMessage(resend.error)}
        </span>
      )}
    </div>
  );
}

function DetailsCard() {
  const session = useSession();
  const { user } = session;
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: { firstName: user.firstName, lastName: user.lastName },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const updated = await api.auth.updateProfile(values);
      // Only the name changed: replace the session in place rather than dropping cached data.
      queryClient.setQueryData(queryKeys.me, updated);
      reset({ firstName: updated.user.firstName, lastName: updated.user.lastName });
      toast({ variant: 'success', title: 'Profile saved' });
    } catch (error) {
      reportFormError(error, setError, { fields: ['firstName', 'lastName'] });
    }
  });

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-4">
          <Avatar name={displayNameOf(session)} className="size-12 text-base" />
          <div className="flex min-w-0 flex-col gap-1">
            <CardTitle>Your details</CardTitle>
            <CardDescription>Your name is shown to your team and in the audit log.</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          {errors.root?.message && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {errors.root.message}
            </p>
          )}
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
          <div>
            <SubmitButton pending={isSubmitting} disabled={!isDirty}>
              Save changes
            </SubmitButton>
          </div>
        </form>

        <div className="flex flex-col gap-2 border-t border-border pt-5">
          <p className="text-sm font-medium">Email address</p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="break-all text-sm">{user.email}</span>
            {user.emailVerified ? (
              <Badge variant="success">Confirmed</Badge>
            ) : (
              <Badge variant="warning">Not confirmed</Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">You sign in with this address.</p>
          {!user.emailVerified && <ResendConfirmation />}
        </div>
      </CardContent>
    </Card>
  );
}

function AccessCard() {
  const session = useSession();
  const roles = session.roles.map((role) => role.name);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Your access</CardTitle>
        <CardDescription>
          {session.tenant
            ? `What you can do in ${session.tenant.name} depends on your roles, which an owner or administrator sets on the Team page.`
            : 'The businesses this account belongs to.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {session.tenant && (
          <DetailList>
            <Detail label="Business">{session.tenant.name}</Detail>
            <Detail label={roles.length === 1 ? 'Role' : 'Roles'}>
              {roles.length > 0 ? roles.join(', ') : 'None'}
            </Detail>
            <Detail label="Branches">
              {session.branchIds === null
                ? 'Every branch'
                : `${session.branchIds.length.toLocaleString()} ${session.branchIds.length === 1 ? 'branch' : 'branches'}`}
            </Detail>
          </DetailList>
        )}
        {session.memberships.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Businesses you belong to</p>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {session.memberships.map((membership) => (
                <li
                  key={membership.tenantId}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm"
                >
                  <span className="min-w-0 break-words font-medium">
                    {membership.tenantName}
                    {membership.tenantId === session.tenant?.id && (
                      <span className="font-normal text-muted-foreground"> · current</span>
                    )}
                  </span>
                  <TenantStatusBadge status={membership.tenantStatus} />
                </li>
              ))}
            </ul>
          </div>
        )}
        {session.user.isPlatformAdmin && (
          <p className="text-sm text-muted-foreground">
            You are also a RentFlow platform administrator.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function SecurityLinkCard({ href }: { href: string }) {
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <CardTitle>Password and devices</CardTitle>
          <CardDescription>
            Change your password, and see or sign out the devices you are signed in on.
          </CardDescription>
        </div>
        <Button variant="outline" asChild>
          <Link href={href}>
            <ShieldCheck aria-hidden="true" />
            Open Security
          </Link>
        </Button>
      </CardHeader>
    </Card>
  );
}

/**
 * The signed-in person's own account. In the business app the password and
 * devices live on the Security page, so `securityHref` links there; without
 * it the caller shows those cards itself.
 */
export function ProfileView({ securityHref }: { securityHref?: string }) {
  return (
    <div className="grid items-start gap-6 xl:grid-cols-2">
      <DetailsCard />
      <div className="flex flex-col gap-6">
        <AccessCard />
        {securityHref && <SecurityLinkCard href={securityHref} />}
      </div>
    </div>
  );
}
