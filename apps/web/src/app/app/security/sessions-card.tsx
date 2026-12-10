'use client';

import type { SessionInfo } from '@rentflow/types';
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  EmptyState,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast,
} from '@rentflow/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MonitorSmartphone } from 'lucide-react';
import { useState } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { api } from '@/lib/api';
import { useTimezone } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { deviceLabel, formatDateTime } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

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
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardTitle>Signed-in devices</CardTitle>
          <CardDescription>
            Every browser or device currently signed in to your account.
          </CardDescription>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={!hasOthers}
          onClick={() => setConfirmingAll(true)}
        >
          Sign out all other devices
        </Button>
      </CardHeader>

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
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Device</TableHead>
              <TableHead>IP address</TableHead>
              <TableHead>Signed in</TableHead>
              <TableHead>Last active</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sessions.data.map((session) => {
              const busy = revoke.isPending && revoke.variables.id === session.id;
              return (
                <TableRow key={session.id}>
                  <TableCell className="whitespace-nowrap font-medium">
                    <span className="flex items-center gap-2">
                      {deviceLabel(session.userAgent)}
                      {session.current && <Badge variant="info">This device</Badge>}
                    </span>
                  </TableCell>
                  <TableCell className="tabular-nums">{session.ip ?? 'Unknown'}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatDateTime(session.createdAt, timezone)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatDateTime(session.lastUsedAt, timezone)}
                  </TableCell>
                  <TableCell className="text-right">
                    {!session.current && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        aria-label={`Sign out ${deviceLabel(session.userAgent)}`}
                        onClick={() => revoke.mutate(session)}
                      >
                        {busy && <Spinner />}
                        Sign out
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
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
