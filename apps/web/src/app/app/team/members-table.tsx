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
  useToast,
} from '@rentflow/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Users } from 'lucide-react';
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
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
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
                <TableRow key={member.id}>
                  <TableCell className="whitespace-nowrap font-medium">
                    {fullName(member)}
                    {member.isSelf && <span className="text-muted-foreground"> (you)</span>}
                  </TableCell>
                  <TableCell>{member.email}</TableCell>
                  <TableCell>
                    <span className="flex flex-wrap gap-1.5">
                      {member.roles.map((role) => (
                        <Badge key={role.id}>{role.name}</Badge>
                      ))}
                    </span>
                  </TableCell>
                  <TableCell className="min-w-32">{branchAccess(member, branches.data)}</TableCell>
                  <TableCell>
                    {member.status === 'ACTIVE' ? (
                      <Badge variant="success">Active</Badge>
                    ) : (
                      <Badge variant="warning">Suspended</Badge>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatDate(member.joinedAt, timezone)}
                  </TableCell>
                  {showActions && (
                    <TableCell>
                      <span className="flex justify-end gap-2">
                        {canUpdate && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setAction({ type: 'roles', member })}
                          >
                            Change roles
                          </Button>
                        )}
                        {canUpdate && canReadBranches && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setAction({ type: 'branches', member })}
                          >
                            Branch access
                          </Button>
                        )}
                        {canUpdate && !member.isSelf && member.status === 'ACTIVE' && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setAction({ type: 'suspend', member })}
                          >
                            Suspend
                          </Button>
                        )}
                        {canUpdate && !member.isSelf && member.status === 'SUSPENDED' && (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() => change.mutate({ type: 'reactivate', member })}
                          >
                            {busy && <Spinner />}
                            Reactivate
                          </Button>
                        )}
                        {canRemove && !member.isSelf && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="text-destructive"
                            onClick={() => setAction({ type: 'remove', member })}
                          >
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
