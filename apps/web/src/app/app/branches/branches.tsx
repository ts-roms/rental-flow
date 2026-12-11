'use client';

import type { BranchInfo } from '@rentflow/types';
import {
  Badge,
  Button,
  Card,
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
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Store } from 'lucide-react';
import { useState } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { useBranches } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';
import { BranchForm } from './branch-form';

type Panel = { mode: 'create' } | { mode: 'edit' | 'deactivate'; branch: BranchInfo };

type QuickChange = { type: 'activate' | 'deactivate' | 'default'; branch: BranchInfo };

const SUCCESS_TITLES: Record<QuickChange['type'], string> = {
  activate: 'Branch activated',
  deactivate: 'Branch deactivated',
  default: 'Default branch changed',
};

const FAILURE_TITLES: Record<QuickChange['type'], string> = {
  activate: 'Could not activate the branch',
  deactivate: 'Could not deactivate the branch',
  default: 'Could not change the default branch',
};

function BranchesTable({
  canManage,
  onOpen,
}: {
  canManage: boolean;
  onOpen: (panel: Panel) => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const branches = useBranches();

  const change = useMutation({
    mutationFn: ({ type, branch }: QuickChange) =>
      type === 'default'
        ? api.branches.makeDefault(branch.id)
        : api.branches.updateStatus(branch.id, { status: 'ACTIVE' }),
    onSuccess: async (_result, { type, branch }) => {
      toast({ title: SUCCESS_TITLES[type], description: branch.name });
      await queryClient.invalidateQueries({ queryKey: queryKeys.branches });
    },
    onError: (error, { type }) =>
      toast({ variant: 'error', title: FAILURE_TITLES[type], description: errorMessage(error) }),
  });

  if (branches.isPending) return <RowsSkeleton label="Loading branches" />;
  if (branches.isError) {
    return (
      <ErrorState
        subject="the branches"
        error={branches.error}
        onRetry={() => void branches.refetch()}
        retrying={branches.isFetching}
      />
    );
  }
  if (branches.data.length === 0) {
    return (
      <EmptyState
        icon={<Store />}
        title="No branches yet"
        description="A branch is a location your business rents from."
        action={
          canManage && (
            <Button onClick={() => onOpen({ mode: 'create' })}>
              <Plus aria-hidden="true" />
              New branch
            </Button>
          )
        }
      />
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Code</TableHead>
          <TableHead>Name</TableHead>
          <TableHead>City</TableHead>
          <TableHead>Status</TableHead>
          {canManage && <TableHead className="text-right">Actions</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {branches.data.map((branch) => {
          const busy = change.isPending && change.variables.branch.id === branch.id;
          const active = branch.status === 'ACTIVE';
          return (
            <TableRow key={branch.id}>
              <TableCell>
                <code className="text-xs">{branch.code}</code>
              </TableCell>
              <TableCell className="font-medium">
                <span className="flex flex-wrap items-center gap-2">
                  {branch.name}
                  {branch.isDefault && <Badge variant="info">Default</Badge>}
                </span>
              </TableCell>
              <TableCell>{branch.city || '—'}</TableCell>
              <TableCell>
                {active ? (
                  <Badge variant="success">Active</Badge>
                ) : (
                  <Badge variant="neutral">Inactive</Badge>
                )}
              </TableCell>
              {canManage && (
                <TableCell>
                  <span className="flex justify-end gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`Edit ${branch.name}`}
                      onClick={() => onOpen({ mode: 'edit', branch })}
                    >
                      Edit
                    </Button>
                    {active && !branch.isDefault && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        aria-label={`Make ${branch.name} the default branch`}
                        onClick={() => change.mutate({ type: 'default', branch })}
                      >
                        {busy && change.variables.type === 'default' && <Spinner />}
                        Make default
                      </Button>
                    )}
                    {/* The default branch must stay active. */}
                    {active && !branch.isDefault && (
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`Deactivate ${branch.name}`}
                        onClick={() => onOpen({ mode: 'deactivate', branch })}
                      >
                        Deactivate
                      </Button>
                    )}
                    {!active && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        aria-label={`Activate ${branch.name}`}
                        onClick={() => change.mutate({ type: 'activate', branch })}
                      >
                        {busy && <Spinner />}
                        Activate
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
  );
}

export function Branches() {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [panel, setPanel] = useState<Panel | null>(null);
  const canManage = can('branches.manage');

  const deactivate = useMutation({
    mutationFn: (branch: BranchInfo) =>
      api.branches.updateStatus(branch.id, { status: 'INACTIVE' }),
    onSuccess: async (_result, branch) => {
      setPanel(null);
      toast({ title: SUCCESS_TITLES.deactivate, description: branch.name });
      await queryClient.invalidateQueries({ queryKey: queryKeys.branches });
    },
  });

  function closePanel() {
    setPanel(null);
    deactivate.reset();
  }

  const editing = panel?.mode === 'create' || panel?.mode === 'edit' ? panel : null;
  const deactivating = panel?.mode === 'deactivate' ? panel.branch : null;

  return (
    <>
      <PageHeader
        title="Branches"
        description="The locations your business operates from."
        actions={
          canManage &&
          can('branches.read') && (
            <Button onClick={() => setPanel({ mode: 'create' })}>
              <Plus aria-hidden="true" />
              New branch
            </Button>
          )
        }
      />
      <RequirePermission permission="branches.manage">
        <Card>
          <BranchesTable canManage={canManage} onOpen={setPanel} />
        </Card>

        <Dialog
          open={editing !== null}
          onClose={closePanel}
          size="lg"
          title={editing?.mode === 'edit' ? `Edit ${editing.branch.name}` : 'New branch'}
        >
          {editing && (
            <BranchForm
              branch={editing.mode === 'edit' ? editing.branch : undefined}
              onDone={closePanel}
            />
          )}
        </Dialog>

        <ConfirmDialog
          open={deactivating !== null}
          destructive
          title="Deactivate this branch?"
          description={`${deactivating?.name ?? 'This branch'} will no longer be available for new work. You can activate it again at any time.`}
          confirmLabel="Deactivate branch"
          pending={deactivate.isPending}
          error={deactivate.isError ? errorMessage(deactivate.error) : undefined}
          onCancel={closePanel}
          onConfirm={() => {
            if (deactivating) deactivate.mutate(deactivating);
          }}
        />
      </RequirePermission>
    </>
  );
}
