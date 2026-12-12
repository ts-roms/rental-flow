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
  StatCard,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  useToast,
} from '@rentflow/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CirclePause,
  CirclePlay,
  Globe,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Star,
  Store,
} from 'lucide-react';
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

/** The figures above the list, counted from the branches already loaded. */
function BranchFigures({ branches }: { branches: readonly BranchInfo[] }) {
  const active = branches.filter((branch) => branch.status === 'ACTIVE').length;
  const main = branches.find((branch) => branch.isDefault);
  const cities = new Set(branches.map((branch) => branch.city.trim()).filter(Boolean)).size;
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard
        label="Active branches"
        icon={<Store />}
        tone="success"
        value={active.toLocaleString()}
      />
      <StatCard
        label="Inactive"
        icon={<CirclePause />}
        tone="neutral"
        value={(branches.length - active).toLocaleString()}
        detail="Kept, but closed to new work"
      />
      <StatCard label="Cities" icon={<MapPin />} tone="accent" value={cities.toLocaleString()} />
      <StatCard
        label="Default branch"
        icon={<Star />}
        tone="warning"
        value={<span className="text-lg">{main?.name ?? 'None'}</span>}
        detail="Chosen first for new work"
      />
    </div>
  );
}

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

  if (branches.isPending) {
    return (
      <Card>
        <RowsSkeleton label="Loading branches" />
      </Card>
    );
  }
  if (branches.isError) {
    return (
      <Card>
        <ErrorState
          subject="the branches"
          error={branches.error}
          onRetry={() => void branches.refetch()}
          retrying={branches.isFetching}
        />
      </Card>
    );
  }
  if (branches.data.length === 0) {
    return (
      <Card>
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
      </Card>
    );
  }

  return (
    <>
      <BranchFigures branches={branches.data} />
      <Card>
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead>Code</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>City</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Contact</TableHead>
              {canManage && <TableHead className="text-right">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {branches.data.map((branch) => {
              const busy = change.isPending && change.variables.branch.id === branch.id;
              const active = branch.status === 'ACTIVE';
              return (
                <TableRow key={branch.id} className={cn(!active && 'opacity-70')}>
                  <TableCell>
                    <code className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs font-semibold">
                      {branch.code}
                    </code>
                  </TableCell>
                  <TableCell>
                    <span className="flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className={cn(
                          'inline-flex size-10 shrink-0 items-center justify-center rounded-lg',
                          active ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
                        )}
                      >
                        <Store className="size-5" />
                      </span>
                      <span className="flex min-w-0 flex-col">
                        <span className="flex flex-wrap items-center gap-2 font-semibold">
                          {branch.name}
                          {branch.isDefault && <Badge variant="info">Default</Badge>}
                        </span>
                      </span>
                    </span>
                  </TableCell>
                  <TableCell>
                    {branch.city ? (
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        <MapPin aria-hidden="true" className="size-3.5 text-muted-foreground" />
                        {branch.city}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {active ? (
                      <Badge variant="success">Active</Badge>
                    ) : (
                      <Badge variant="neutral">Inactive</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    {branch.phone || branch.email || branch.timezone ? (
                      <span className="flex flex-col gap-0.5">
                        {branch.phone && (
                          <a
                            href={`tel:${branch.phone}`}
                            className="inline-flex items-center gap-1.5 whitespace-nowrap hover:underline"
                          >
                            <Phone aria-hidden="true" className="size-3.5 text-muted-foreground" />
                            {branch.phone}
                          </a>
                        )}
                        {branch.email && (
                          <a
                            href={`mailto:${branch.email}`}
                            className="inline-flex items-center gap-1.5 break-all hover:underline"
                          >
                            <Mail aria-hidden="true" className="size-3.5 text-muted-foreground" />
                            {branch.email}
                          </a>
                        )}
                        {branch.timezone && (
                          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Globe aria-hidden="true" className="size-3.5" />
                            {branch.timezone}
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  {canManage && (
                    <TableCell>
                      <span className="flex flex-wrap justify-end gap-1">
                        {active && !branch.isDefault && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            aria-label={`Make ${branch.name} the default branch`}
                            onClick={() => change.mutate({ type: 'default', branch })}
                          >
                            {busy && change.variables.type === 'default' ? (
                              <Spinner />
                            ) : (
                              <Star aria-hidden="true" />
                            )}
                            Make default
                          </Button>
                        )}
                        {/* The default branch must stay active. */}
                        {active && !branch.isDefault && (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Deactivate ${branch.name}`}
                            onClick={() => onOpen({ mode: 'deactivate', branch })}
                          >
                            <CirclePause aria-hidden="true" />
                            Deactivate
                          </Button>
                        )}
                        {!active && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            aria-label={`Activate ${branch.name}`}
                            onClick={() => change.mutate({ type: 'activate', branch })}
                          >
                            {busy ? <Spinner /> : <CirclePlay aria-hidden="true" />}
                            Activate
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Edit ${branch.name}`}
                          title="Edit"
                          onClick={() => onOpen({ mode: 'edit', branch })}
                        >
                          <Pencil aria-hidden="true" />
                        </Button>
                      </span>
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </>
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
        <div className="flex flex-col gap-6">
          <BranchesTable canManage={canManage} onOpen={setPanel} />
        </div>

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
