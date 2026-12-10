'use client';

import { Alert, Button, Spinner } from '@rentflow/ui';
import { useMutation } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

export function VerifyEmailBanner({ email }: { email: string }) {
  const resend = useMutation({ mutationFn: () => api.auth.resendVerification() });

  return (
    <Alert variant="warning" title="Verify your email address">
      <p>
        We sent a verification link to <span className="font-medium break-all">{email}</span>. Open
        it to confirm the address belongs to you.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button
          variant="outline"
          size="sm"
          className="text-foreground"
          onClick={() => resend.mutate()}
          disabled={resend.isPending}
        >
          {resend.isPending && <Spinner />}
          Resend verification email
        </Button>
        {resend.isSuccess && (
          <span role="status" className="font-medium text-success">
            Sent. Check your inbox.
          </span>
        )}
        {resend.isError && (
          <span role="alert" className="font-medium text-destructive">
            {errorMessage(resend.error)}
          </span>
        )}
      </div>
    </Alert>
  );
}
