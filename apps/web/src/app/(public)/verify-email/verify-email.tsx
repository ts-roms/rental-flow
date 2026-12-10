'use client';

import { AuthErrorCodes } from '@rentflow/types';
import { Alert, Button, Spinner } from '@rentflow/ui';
import { opaqueTokenSchema } from '@rentflow/validation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AuthCard } from '@/components/auth-card';
import { InvalidLink } from '@/components/invalid-link';
import { api } from '@/lib/api';
import { errorMessage, hasErrorCode } from '@/lib/errors';
import { APP_HOME } from '@/lib/navigation';
import { queryKeys } from '@/lib/query-keys';
import { safeStoreLandingPath } from '@/lib/store';

export function VerifyEmail() {
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  // A customer's link says which business's site to return to. Anything else opens the app.
  const storePath = safeStoreLandingPath(params.get('next'));
  const tokenIsWellFormed = opaqueTokenSchema.safeParse(token).success;
  const queryClient = useQueryClient();

  // A query rather than an effect: the cache makes the call exactly once per
  // token, even when React mounts the component twice in development.
  const verification = useQuery({
    queryKey: queryKeys.emailVerification(token),
    queryFn: async () => {
      await api.auth.verifyEmail(token);
      // The signed-in session, if any, now has a verified address. On a fresh
      // page load the first session request is still on its way and was sent
      // before the address was verified; invalidating alone would wait for
      // that stale answer instead of asking again, so it is dropped first.
      await queryClient.cancelQueries({ queryKey: queryKeys.me });
      await queryClient.invalidateQueries({ queryKey: queryKeys.me });
      return true;
    },
    enabled: tokenIsWellFormed,
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
  });

  const invalid =
    !tokenIsWellFormed || hasErrorCode(verification.error, AuthErrorCodes.TOKEN_INVALID);
  if (invalid) {
    return (
      <InvalidLink>
        {storePath
          ? 'Confirmation links work once and expire. Sign in to your account and use “Send the link again” to get a new one.'
          : 'Verification links work once and expire. Sign in and use “Resend verification email” on the overview page to get a new one.'}
      </InvalidLink>
    );
  }

  if (verification.isError) {
    return (
      <AuthCard title="We could not verify your email">
        <Alert variant="danger">{errorMessage(verification.error)}</Alert>
        <Button
          variant="outline"
          onClick={() => void verification.refetch()}
          disabled={verification.isFetching}
        >
          {verification.isFetching && <Spinner />}
          Try again
        </Button>
      </AuthCard>
    );
  }

  if (verification.isSuccess) {
    return (
      <AuthCard title="Email verified">
        <Alert variant="success">Thank you. Your email address is confirmed.</Alert>
        <Button asChild>
          {storePath ? (
            <Link href={storePath}>Continue to your account</Link>
          ) : (
            <Link href={APP_HOME}>Continue to RentFlow</Link>
          )}
        </Button>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Verifying your email">
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner />
        One moment…
      </p>
    </AuthCard>
  );
}
