'use client';

import type { AuthContext } from '@rentflow/types';
import { Card, EmptyState } from '@rentflow/ui';
import { Ban, Hourglass } from 'lucide-react';
import { SignOutButton } from '@/components/sign-out-button';
import { activeMemberships, TenantSwitcher } from './tenant-switcher';

function names(list: readonly string[]): string {
  return new Intl.ListFormat('en', { style: 'long', type: 'conjunction' }).format(list);
}

/** Why the account has no business to work in, when one is awaiting approval or suspended. */
export function blockedReason(
  session: AuthContext,
): { state: 'PENDING' | 'SUSPENDED'; businesses: string[] } | null {
  for (const state of ['PENDING', 'SUSPENDED'] as const) {
    const businesses = session.memberships
      .filter((membership) => membership.tenantStatus === state)
      .map((membership) => membership.tenantName);
    if (businesses.length > 0) return { state, businesses };
  }
  return null;
}

interface BlockedBusinessProps {
  session: AuthContext;
  state: 'PENDING' | 'SUSPENDED';
  businesses: readonly string[];
}

/** A plain page shown instead of the app while the account's business cannot be used. */
export function BlockedBusiness({ session, state, businesses }: BlockedBusinessProps) {
  const canSwitch = activeMemberships(session).length > 0;
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 px-4 py-10">
      <Card>
        <EmptyState
          icon={state === 'PENDING' ? <Hourglass /> : <Ban />}
          title={
            state === 'PENDING'
              ? 'Your business is awaiting approval'
              : 'This business has been suspended. Contact support.'
          }
          description={
            state === 'PENDING'
              ? `${names(businesses)} has been registered and is waiting for RentFlow to approve it. You can sign in again once it is approved.`
              : `${names(businesses)} cannot be used while it is suspended.`
          }
          action={
            <div className="flex flex-col items-center gap-3">
              {canSwitch && (
                <div className="flex flex-col items-center gap-1.5 text-sm text-muted-foreground">
                  <span>Work in another business:</span>
                  <TenantSwitcher session={session} />
                </div>
              )}
              <SignOutButton />
            </div>
          }
        />
      </Card>
      <p className="text-center text-xs text-muted-foreground">
        Signed in as <span className="break-all">{session.user.email}</span>
      </p>
    </main>
  );
}
