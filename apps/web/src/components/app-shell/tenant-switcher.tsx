'use client';

import type { AuthContext } from '@rentflow/types';
import { Select, useToast } from '@rentflow/ui';
import { useMutation } from '@tanstack/react-query';
import { useId } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

/** Businesses the session can work in: only approved, unsuspended ones. */
export function activeMemberships(session: AuthContext) {
  return session.memberships.filter((membership) => membership.tenantStatus === 'ACTIVE');
}

/** Moves the session to another business the person belongs to. */
export function useSwitchTenant() {
  const { setSession } = useAuth();
  const { toast } = useToast();
  return useMutation({
    mutationFn: (tenantId: string) => api.auth.switchTenant(tenantId),
    onSuccess: (next) => {
      // setSession also discards everything cached for the business being left.
      setSession(next);
      toast({ title: `Switched to ${next.tenant?.name ?? 'another business'}` });
    },
    onError: (error) =>
      toast({
        variant: 'error',
        title: 'Could not switch business',
        description: errorMessage(error),
      }),
  });
}

/** A plain list of the businesses, for pages outside the app's frame. */
export function TenantSwitcher({ session }: { session: AuthContext }) {
  const switchTenant = useSwitchTenant();
  const id = useId();

  return (
    <div className="min-w-0">
      <label htmlFor={id} className="sr-only">
        Business
      </label>
      <Select
        id={id}
        className="h-8 max-w-44 sm:max-w-56"
        value={session.tenant?.id ?? ''}
        disabled={switchTenant.isPending}
        onChange={(event) => switchTenant.mutate(event.target.value)}
      >
        {!session.tenant && (
          <option value="" disabled>
            Select a business
          </option>
        )}
        {activeMemberships(session).map((membership) => (
          <option key={membership.tenantId} value={membership.tenantId}>
            {membership.tenantName}
          </option>
        ))}
      </Select>
    </div>
  );
}
