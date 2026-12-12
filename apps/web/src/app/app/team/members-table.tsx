'use client';

import type { BranchInfo, MemberInfo } from '@rentflow/types';
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Dialog,
  EmptyState,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  useToast,
} from '@rentflow/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CirclePause, CirclePlay, KeyRound, MapPin, UserMinus, Users } from 'lucide-react';
import { initialsOf } from '@/components/avatar';
import { useState } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { api } from '@/lib/api';
import { useAuth, useTimezone } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { formatDate } from '@/lib/format';
import { useBranches } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';
import { BranchAccessForm } from './branch-access-form';
import { ChangeRolesForm } from './change-roles-form';

type StatusChange = 'suspend' | 'reactivate' | 'remove';

type PendingAction =
  | { type: 'roles' | 'branches'; member: MemberInfo }
  | { type: 'suspend' | 'remove'; member: MemberInfo };

const SUCCESS_TITLES: Record<StatusChange, string> = {
  suspend: 'Member suspended',
  reactivate: 'Member reactivated',
  remove: 'Member removed',
};

function fullName(member: MemberInfo): string {
  return `${member.firstName} ${member.lastName}`;
}

/** The branches a member may work in. Names need `branches.read`; without it only a count is shown. */
function branchAccess(member: MemberInfo, branches: readonly BranchInfo[] | undefined): string {
  const count = member.branchIds.length;
  if (count === 0) return 'All branches';
  if (!branches) return `${count} ${count === 1 ? 'branch' : 'branches'}`;
  const names = new Map(branches.map((branch) => [branch.id, branch.name]));
  return member.branchIds.map((id) => names.get(id) ?? 'Unknown branch').join(', ');
}

export function MembersTable() {
  const { can } = useAuth();
  const timezone = useTimezone();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [action, setAction] = useState<PendingAction | null>(null);

  const members = useQuery({
    queryKey: queryKeys.members,
    queryFn: ({ signal }) => api.members.list({ signal }),
  });

  const canReadBranches = can('branches.read');
  const branches = useBranches({ enabled: canReadBranches });

  const change = useMutation({
    mutationFn: async ({ type, member }: { type: StatusChange; member: MemberInfo }) => {
      if (type === 'remove') return api.members.remove(member.id);
      await api.members.updateStatus(member.id, {
        status: type === 'suspend' ? 'SUSPENDED' : 'ACTIVE',
      });
    },
    onSuccess: async (_result, { type, member }) => {
      setAction(null);
      toast({ title: SUCCESS_TITLES[type], description: fullName(member) });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.members }),
        queryClient.invalidateQueries({ queryKey: queryKeys.roles }),
      ]);
    },
    onError: (error, { type }) => {
      // Suspend and remove report the refusal inside their confirmation dialog.
      if (type !== 'reactivate') return;
      toast({
        variant: 'error',
        title: 'Could not reactivate the member',
        description: errorMessage(error),
      });
    },
  });

  function closeDialog() {
    setAction(null);
    change.reset();
  }

  const canUpdate = can('members.update');
  const canRemove = can('members.remove');
  const showActions = canUpdate || canRemove;
  const confirming = action?.type === 'suspend' || action?.type === 'remove' ? action : null;
  const confirmingName = confirming ? fullName(confirming.member) : 'This person';

  return (
    <Card>
      <CardHeader>
        <CardTitle>Members</CardTitle>
        <CardDescription>
          Everyone with access to this business, and what they can do.
        </CardDescription>
      </CardHeader>

      {members.isPending ? (
        <RowsSkeleton label="Loading members" />
      ) : members.isError ? (
        <ErrorState
          subject="the members"
          error={members.error}
          onRetry={() => void members.refetch()}
          retrying={members.isFetching}
        />
      ) : members.data.length === 0 ? (
        <EmptyState
          icon={<Users />}
          title="No members yet"
          description="People appear here once they accept an invitation."
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead>Member</TableHead>
              <TableHead>Roles</TableHead>
              <TableHead>Branches</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Joined</TableHead>
              {showActions && <TableHead className="text-right">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.data.map((member) => {
              const busy = change.isPending && change.variables.member.id === member.id;
              return (
                <TableRow
                  key={member.id}
                  className={cn(member.status === 'SUSPENDED' && 'opacity-70')}
                >
                  <TableCell>
                    <span className="flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className={cn(
                          'inline-flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold',
                          member.isSelf
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-primary/10 text-primary',
                        )}
                      >
                        {initialsOf(fullName(member))}
                      </span>
                      <span className="flex min-w-0 flex-col">
                        <span className="whitespace-nowrap font-semibold">
                          {fullName(member)}
                          {member.isSelf && (
                            <span className="font-normal text-muted-foreground"> (you)</span>
                          )}
                        </span>
                        <a
                          href={`mailto:${member.email}`}
                          className="break-all text-sm text-muted-foreground hover:text-foreground hover:underline"
                        >
                          {member.email}
                        </a>
                      </span>
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className="flex flex-wrap gap-1.5">
                      {member.roles.map((role) => (
                        <Badge key={role.id}>{role.name}</Badge>
                      ))}
                    </span>
                  </TableCell>
                  <TableCell className="min-w-32">
                    <span className="inline-flex items-start gap-1.5 text-sm">
                      <MapPin
                        aria-hidden="true"
                        className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                      />
                      {branchAccess(member, branches.data)}
                    </span>
                  </TableCell>
                  <TableCell>
                    {member.status === 'ACTIVE' ? (
                      <Badge variant="success">Active</Badge>
                    ) : (
                      <Badge variant="warning">Suspended</Badge>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                    {formatDate(member.joinedAt, timezone)}
                  </TableCell>
                  {showActions && (
                    <TableCell>
                      <span className="flex flex-wrap justify-end gap-1">
                        {canUpdate && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setAction({ type: 'roles', member })}
                          >
                            <Users aria-hidden="true" />
                            Change roles
                          </Button>
                        )}
                        {canUpdate && canReadBranches && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setAction({ type: 'branches', member })}
                          >
                            <KeyRound aria-hidden="true" />
                            Branch access
                          </Button>
                        )}
                        {canUpdate && !member.isSelf && member.status === 'ACTIVE' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setAction({ type: 'suspend', member })}
                          >
                            <CirclePause aria-hidden="true" />
                            Suspend
                          </Button>
                        )}
                        {canUpdate && !member.isSelf && member.status === 'SUSPENDED' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            onClick={() => change.mutate({ type: 'reactivate', member })}
                          >
                            {busy ? <Spinner /> : <CirclePlay aria-hidden="true" />}
                            Reactivate
                          </Button>
                        )}
                        {canRemove && !member.isSelf && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                            onClick={() => setAction({ type: 'remove', member })}
                          >
                            <UserMinus aria-hidden="true" />
                            Remove
                          </Button>
                        )}
                      </span>
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <Dialog
        open={action?.type === 'roles'}
        onClose={closeDialog}
        title="Change roles"
        description={action ? `Choose the roles ${fullName(action.member)} holds.` : undefined}
      >
        {action?.type === 'roles' && (
          <ChangeRolesForm member={action.member} onDone={closeDialog} />
        )}
      </Dialog>

      <Dialog
        open={action?.type === 'branches'}
        onClose={closeDialog}
        title="Branch access"
        description={
          action ? `Choose the branches ${fullName(action.member)} can work in.` : undefined
        }
      >
        {action?.type === 'branches' && (
          <BranchAccessForm member={action.member} onDone={closeDialog} />
        )}
      </Dialog>

      <ConfirmDialog
        open={confirming !== null}
        destructive
        title={confirming?.type === 'remove' ? 'Remove this member?' : 'Suspend this member?'}
        description={
          confirming?.type === 'remove'
            ? `${confirmingName} will lose all access to this business. To bring them back you will need to invite them again.`
            : `${confirmingName} will be signed out and unable to use this business until reactivated.`
        }
        confirmLabel={confirming?.type === 'remove' ? 'Remove member' : 'Suspend member'}
        pending={change.isPending}
        error={change.isError ? errorMessage(change.error) : undefined}
        onCancel={closeDialog}
        onConfirm={() => {
          if (confirming) change.mutate({ type: confirming.type, member: confirming.member });
        }}
      />
    </Card>
  );
}
