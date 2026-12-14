'use client';

import type { SessionInfo } from '@rentflow/types';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Spinner,
  cn,
  useToast,
} from '@rentflow/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Monitor, MonitorSmartphone, Smartphone, Tablet, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { formatTime } from '@/components/bookings/time';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { IconCardHeader } from '@/components/icon-card-header';
import { api } from '@/lib/api';
import { useTimezone } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { deviceLabel, formatDate } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

/** The kind of device a browser's user agent describes, for its icon. */
function deviceIcon(userAgent: string | null): LucideIcon {
  if (!userAgent) return MonitorSmartphone;
  if (/iPad|Tablet/i.test(userAgent)) return Tablet;
  if (/Mobile|iPhone|Android/i.test(userAgent)) return Smartphone;
  return Monitor;
}

/** "Dec 14, 2026, 12:42 PM" as a date with its time beside it. */
function When({
  label,
  iso,
  timezone,
}: {
  label: string;
  iso: string;
  timezone: string | undefined;
}) {
  return (
    <span className="flex flex-col">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="whitespace-nowrap text-sm">
        {formatDate(iso, timezone)}{' '}
        <span className="text-muted-foreground">{formatTime(iso, timezone)}</span>
      </span>
    </span>
  );
}

/** This device first, then the others by when they were last used. */
const inOrder = (sessions: readonly SessionInfo[]) =>
  [...sessions].sort(
    (a, b) => Number(b.current) - Number(a.current) || b.lastUsedAt.localeCompare(a.lastUsedAt),
  );

export function SessionsCard() {
  const timezone = useTimezone();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [confirmingAll, setConfirmingAll] = useState(false);

  const sessions = useQuery({
    queryKey: queryKeys.sessions,
    queryFn: ({ signal }) => api.auth.sessions.list({ signal }),
  });

  const refreshList = () => queryClient.invalidateQueries({ queryKey: queryKeys.sessions });

  const revoke = useMutation({
    mutationFn: (session: SessionInfo) => api.auth.sessions.revoke(session.id),
    onSuccess: async (_result, session) => {
      toast({ title: 'Device signed out', description: deviceLabel(session.userAgent) });
      await refreshList();
    },
    onError: (error) =>
      toast({
        variant: 'error',
        title: 'Could not sign out the device',
        description: errorMessage(error),
      }),
  });

  const revokeOthers = useMutation({
    mutationFn: () => api.auth.sessions.revokeOthers(),
    onSuccess: async ({ revoked }) => {
      setConfirmingAll(false);
      toast({
        title:
          revoked === 0
            ? 'No other devices were signed in'
            : `Signed out ${revoked} other ${revoked === 1 ? 'device' : 'devices'}`,
      });
      await refreshList();
    },
  });

  function closeDialog() {
    setConfirmingAll(false);
    revokeOthers.reset();
  }

  const hasOthers = sessions.data?.some((session) => !session.current) ?? false;

  return (
    <Card>
      <IconCardHeader
        icon={MonitorSmartphone}
        title={
          <span className="flex flex-wrap items-center gap-2">
            Signed-in devices
            {sessions.data && <Badge>{sessions.data.length}</Badge>}
          </span>
        }
        description="Every browser or device currently signed in to your account."
        aside={
          <Button
            variant="outline"
            size="sm"
            disabled={!hasOthers}
            onClick={() => setConfirmingAll(true)}
          >
            Sign out all other devices
          </Button>
        }
      />

      {sessions.isPending ? (
        <RowsSkeleton label="Loading signed-in devices" rows={3} />
      ) : sessions.isError ? (
        <ErrorState
          subject="your signed-in devices"
          error={sessions.error}
          onRetry={() => void sessions.refetch()}
          retrying={sessions.isFetching}
        />
      ) : sessions.data.length === 0 ? (
        <EmptyState icon={<MonitorSmartphone />} title="No signed-in devices" />
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {inOrder(sessions.data).map((session) => {
            const busy = revoke.isPending && revoke.variables.id === session.id;
            const Icon = deviceIcon(session.userAgent);
            const label = deviceLabel(session.userAgent);
            return (
              <li
                key={session.id}
                className={cn('flex flex-col gap-3 px-6 py-4', session.current && 'bg-primary/5')}
              >
                <div className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'inline-flex size-10 shrink-0 items-center justify-center rounded-lg',
                      session.current
                        ? 'bg-primary/15 text-primary'
                        : 'bg-muted text-muted-foreground',
                    )}
                  >
                    <Icon className="size-5" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex flex-wrap items-center gap-2 font-medium">
                      {label}
                      {session.current && <Badge variant="info">This device</Badge>}
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {session.ip ? `IP address ${session.ip}` : 'IP address unknown'}
                    </span>
                  </span>
                  {!session.current && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="shrink-0"
                      disabled={busy}
                      aria-label={`Sign out ${label}`}
                      onClick={() => revoke.mutate(session)}
                    >
                      {busy && <Spinner />}
                      Sign out
                    </Button>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-8 gap-y-2 pl-[3.25rem]">
                  <When label="Signed in" iso={session.createdAt} timezone={timezone} />
                  <When label="Last active" iso={session.lastUsedAt} timezone={timezone} />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={confirmingAll}
        destructive
        title="Sign out all other devices?"
        description="Every device except this one will be signed out and will need your password to sign in again."
        confirmLabel="Sign out other devices"
        pending={revokeOthers.isPending}
        error={revokeOthers.isError ? errorMessage(revokeOthers.error) : undefined}
        onCancel={closeDialog}
        onConfirm={() => revokeOthers.mutate()}
      />
    </Card>
  );
}
