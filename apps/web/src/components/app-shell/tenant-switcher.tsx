'use client';

import type { AuthContext } from '@rentflow/types';
import { cn, Select, useToast } from '@rentflow/ui';
import { useMutation } from '@tanstack/react-query';
import { Building2, ChevronsUpDown } from 'lucide-react';
import { useId } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

/** Businesses the session can work in: only approved, unsuspended ones. */
export function activeMemberships(session: AuthContext) {
  return session.memberships.filter((membership) => membership.tenantStatus === 'ACTIVE');
}

function useSwitchTenant() {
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

/**
 * The business this session works in, shown in the top bar. When the account
 * belongs to more than one, the chip is a list to switch between them.
 */
export function BusinessChip({ session, canSwitch }: { session: AuthContext; canSwitch: boolean }) {
  const switchTenant = useSwitchTenant();
  const id = useId();
  const name = session.tenant?.name ?? 'No business selected';
  const role = session.roles[0]?.name;

  return (
    <div
      className={cn(
        'relative flex h-10 min-w-0 max-w-48 items-center gap-2.5 rounded-xl border border-border bg-card px-2 shadow-xs sm:max-w-64',
        canSwitch &&
          'focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20 hover:bg-muted/60',
      )}
    >
      <span
        aria-hidden="true"
        className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
      >
        <Building2 className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col leading-tight">
        <span className="truncate text-sm font-semibold">{name}</span>
        {role && (
          <span className="hidden truncate text-xs text-muted-foreground sm:block">{role}</span>
        )}
      </span>
      {canSwitch && (
        <>
          <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <label htmlFor={id} className="sr-only">
            Business
          </label>
          {/* A native list over the whole chip keeps platform keyboard and screen-reader behaviour. */}
          <select
            id={id}
            className="absolute inset-0 cursor-pointer appearance-none rounded-xl opacity-0 disabled:cursor-wait"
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
          </select>
        </>
      )}
    </div>
  );
}
