import { Alert } from '@rentflow/ui';
import type { ReactNode } from 'react';
import { AuthCard } from '@/components/auth-card';

/** Shown when an emailed link is missing its token, or the token is used up or expired. */
export function InvalidLink({ children }: { children: ReactNode }) {
  return (
    <AuthCard title="This link is not valid">
      <Alert variant="danger">The link is invalid or has expired.</Alert>
      <p className="text-sm text-muted-foreground">{children}</p>
    </AuthCard>
  );
}
