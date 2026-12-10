'use client';

import { AuthErrorCodes, type InvitationPreview } from '@rentflow/types';
import { Alert, Button, Skeleton, Spinner } from '@rentflow/ui';
import { opaqueTokenSchema } from '@rentflow/validation';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { AuthCard } from '@/components/auth-card';
import { InvalidLink } from '@/components/invalid-link';
import { api } from '@/lib/api';
import { errorMessage, hasErrorCode } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { ExistingAccountForm, NewAccountForm } from './accept-invite-forms';

function InvitationSummary({ preview }: { preview: InvitationPreview }) {
  return (
    <p className="text-sm">
      <strong className="font-semibold">{preview.tenantName}</strong> invited{' '}
      <strong className="font-semibold break-all">{preview.email}</strong> to join as{' '}
      <strong className="font-semibold">{preview.roleName}</strong>.
    </p>
  );
}

export function AcceptInvite() {
  const token = useSearchParams().get('token') ?? '';
  const tokenIsWellFormed = opaqueTokenSchema.safeParse(token).success;

  const preview = useQuery({
    queryKey: queryKeys.invitationPreview(token),
    queryFn: ({ signal }) => api.auth.invitationPreview(token, { signal }),
    enabled: tokenIsWellFormed,
    // Accepting uses the invitation up, so a later refetch would wrongly report it invalid.
    staleTime: Infinity,
  });

  if (!tokenIsWellFormed || hasErrorCode(preview.error, AuthErrorCodes.TOKEN_INVALID)) {
    return (
      <InvalidLink>
        Invitations can be used once and expire. Ask the person who invited you to send a new one.
      </InvalidLink>
    );
  }

  if (preview.isError) {
    return (
      <AuthCard title="We could not load your invitation">
        <Alert variant="danger">{errorMessage(preview.error)}</Alert>
        <Button
          variant="outline"
          onClick={() => void preview.refetch()}
          disabled={preview.isFetching}
        >
          {preview.isFetching && <Spinner />}
          Retry
        </Button>
      </AuthCard>
    );
  }

  if (!preview.data) {
    return (
      <AuthCard title="Accept your invitation">
        <div role="status" aria-label="Loading your invitation" className="flex flex-col gap-3">
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Accept your invitation">
      <InvitationSummary preview={preview.data} />
      {preview.data.userExists ? (
        <ExistingAccountForm token={token} email={preview.data.email} />
      ) : (
        <NewAccountForm token={token} email={preview.data.email} />
      )}
    </AuthCard>
  );
}
