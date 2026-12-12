'use client';

import type { InvitationInfo, InvitationStatus } from '@rentflow/types';
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  useToast,
  type BadgeProps,
} from '@rentflow/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail, MailPlus, X } from 'lucide-react';
import { useState } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { api } from '@/lib/api';
import { useAuth, useTimezone } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { formatDate } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

const TILES: Record<InvitationStatus, string> = {
  PENDING: 'bg-primary/10 text-primary',
  ACCEPTED: 'bg-success/15 text-success',
  REVOKED: 'bg-muted text-muted-foreground',
  EXPIRED: 'bg-warning/15 text-warning',
};

const STATUS: Record<InvitationStatus, { label: string; variant: BadgeProps['variant'] }> = {
  PENDING: { label: 'Pending', variant: 'info' },
  ACCEPTED: { label: 'Accepted', variant: 'success' },
  REVOKED: { label: 'Revoked', variant: 'neutral' },
  EXPIRED: { label: 'Expired', variant: 'warning' },
};

export function InvitationsTable() {
  const { can } = useAuth();
  const timezone = useTimezone();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [revoking, setRevoking] = useState<InvitationInfo | null>(null);

  const invitations = useQuery({
    queryKey: queryKeys.invitations,
    queryFn: ({ signal }) => api.invitations.list({ signal }),
  });

  const revoke = useMutation({
    mutationFn: (invitation: InvitationInfo) => api.invitations.revoke(invitation.id),
    onSuccess: async (_result, invitation) => {
      setRevoking(null);
      toast({ title: 'Invitation revoked', description: invitation.email });
      await queryClient.invalidateQueries({ queryKey: queryKeys.invitations });
    },
  });

  function closeDialog() {
    setRevoking(null);
    revoke.reset();
  }

  const canRevoke = can('members.invite');

  return (
    <Card>
      <CardHeader>
        <CardTitle>Invitations</CardTitle>
        <CardDescription>
          Invitations sent for this business and what became of them.
        </CardDescription>
      </CardHeader>

      {invitations.isPending ? (
        <RowsSkeleton label="Loading invitations" rows={3} />
      ) : invitations.isError ? (
        <ErrorState
          subject="the invitations"
          error={invitations.error}
          onRetry={() => void invitations.refetch()}
          retrying={invitations.isFetching}
        />
      ) : invitations.data.length === 0 ? (
        <EmptyState
          icon={<MailPlus />}
          title="No invitations"
          description="Invitations you send are listed here until they are accepted, revoked, or expire."
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead>Email</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Sent</TableHead>
              <TableHead>Expires</TableHead>
              {canRevoke && <TableHead className="text-right">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {invitations.data.map((invitation) => (
              <TableRow
                key={invitation.id}
                className={cn(invitation.status !== 'PENDING' && 'text-muted-foreground')}
              >
                <TableCell>
                  <span className="flex items-center gap-3">
                    <span
                      aria-hidden="true"
                      className={cn(
                        'inline-flex size-8 shrink-0 items-center justify-center rounded-lg',
                        TILES[invitation.status],
                      )}
                    >
                      <Mail className="size-4" />
                    </span>
                    <span className="break-all font-medium text-foreground">
                      {invitation.email}
                    </span>
                  </span>
                </TableCell>
                <TableCell>
                  <span className="whitespace-nowrap rounded-full border border-border px-2.5 py-0.5 text-xs font-medium">
                    {invitation.role.name}
                  </span>
                </TableCell>
                <TableCell>
                  <Badge variant={STATUS[invitation.status].variant}>
                    {STATUS[invitation.status].label}
                  </Badge>
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {formatDate(invitation.createdAt, timezone)}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {formatDate(invitation.expiresAt, timezone)}
                </TableCell>
                {canRevoke && (
                  <TableCell className="text-right">
                    {invitation.status === 'PENDING' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => setRevoking(invitation)}
                      >
                        <X aria-hidden="true" />
                        Revoke
                      </Button>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <ConfirmDialog
        open={revoking !== null}
        destructive
        title="Revoke this invitation?"
        description={`The link sent to ${revoking?.email ?? 'this person'} will stop working.`}
        confirmLabel="Revoke invitation"
        pending={revoke.isPending}
        error={revoke.isError ? errorMessage(revoke.error) : undefined}
        onCancel={closeDialog}
        onConfirm={() => {
          if (revoking) revoke.mutate(revoking);
        }}
      />
    </Card>
  );
}
