'use client';

import {
  Badge,
  Button,
  Card,
  EmptyState,
  StatCard,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
} from '@rentflow/ui';
import type { RoleInfo } from '@rentflow/types';
import {
  Eye,
  Lock,
  Pencil,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserCog,
  Users,
} from 'lucide-react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { usePermissions, useRoles } from '@/lib/queries';
import type { RolePanel, RoleRights } from './roles';

interface RolesTableProps {
  rights: RoleRights;
  onOpen: (panel: RolePanel) => void;
}

/** The tile a role wears: locked for Owner and Administrator, a shield for the other built-in ones. */
function RoleTile({ role }: { role: RoleInfo }) {
  const Icon = !role.isSystem ? UserCog : role.isEditable ? ShieldCheck : Lock;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-10 shrink-0 items-center justify-center rounded-lg',
        role.isSystem ? 'bg-primary/10 text-primary' : 'bg-chart-violet/15 text-chart-violet',
      )}
    >
      <Icon className="size-5" />
    </span>
  );
}

/** The figures above the list, counted from the roles already loaded. */
function RoleFigures({ roles }: { roles: readonly RoleInfo[] }) {
  const builtIn = roles.filter((role) => role.isSystem);
  const changed = builtIn.filter((role) => role.isCustomized).length;
  const unused = roles.filter((role) => role.memberCount === 0).length;
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard
        label="Built-in roles"
        icon={<ShieldCheck />}
        value={builtIn.length.toLocaleString()}
      />
      <StatCard
        label="Custom roles"
        icon={<UserCog />}
        tone="accent"
        value={(roles.length - builtIn.length).toLocaleString()}
      />
      <StatCard
        label="Changed built-ins"
        icon={<SlidersHorizontal />}
        tone="warning"
        value={changed.toLocaleString()}
        detail="Can be reset to their defaults"
      />
      <StatCard
        label="Held by nobody"
        icon={<Users />}
        tone="neutral"
        value={unused.toLocaleString()}
      />
    </div>
  );
}

export function RolesTable({ rights, onOpen }: RolesTableProps) {
  const roles = useRoles();
  const permissions = usePermissions();
  const totalPermissions = permissions.data?.length;

  if (roles.isPending) {
    return (
      <Card>
        <RowsSkeleton label="Loading roles" rows={6} />
      </Card>
    );
  }
  if (roles.isError) {
    return (
      <Card>
        <ErrorState
          subject="the roles"
          error={roles.error}
          onRetry={() => void roles.refetch()}
          retrying={roles.isFetching}
        />
      </Card>
    );
  }
  if (roles.data.length === 0) {
    return (
      <Card>
        <EmptyState icon={<UserCog />} title="This business has no roles" />
      </Card>
    );
  }

  return (
    <>
      <RoleFigures roles={roles.data} />
      <Card>
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead>Name</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Description</TableHead>
              <TableHead className="text-right">Members</TableHead>
              <TableHead className="text-right">Permissions</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {roles.data.map((role) => (
              <TableRow key={role.id}>
                <TableCell>
                  <span className="flex items-center gap-3">
                    <RoleTile role={role} />
                    <span className="whitespace-nowrap font-semibold">{role.name}</span>
                  </span>
                </TableCell>
                <TableCell>
                  <span className="flex flex-wrap gap-1.5">
                    {role.isSystem ? <Badge>System</Badge> : <Badge variant="info">Custom</Badge>}
                    {role.isCustomized && <Badge variant="warning">Changed</Badge>}
                  </span>
                </TableCell>
                <TableCell className="min-w-56 max-w-md text-sm text-muted-foreground">
                  {role.description}
                </TableCell>
                <TableCell className="text-right">
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 tabular-nums',
                      role.memberCount === 0 && 'text-muted-foreground',
                    )}
                  >
                    <Users aria-hidden="true" className="size-3.5 text-muted-foreground" />
                    {role.memberCount}
                  </span>
                </TableCell>
                <TableCell className="text-right">
                  <span className="ml-auto flex w-28 flex-col items-end gap-1">
                    <span className="text-sm font-medium tabular-nums">
                      {role.permissions.length}
                    </span>
                    {totalPermissions ? (
                      // Repeats the figure above it, so it is hidden from screen readers.
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
                      >
                        <span
                          className="block h-full rounded-full bg-primary"
                          style={{
                            width: `${Math.min(100, (role.permissions.length / totalPermissions) * 100)}%`,
                          }}
                        />
                      </span>
                    ) : null}
                  </span>
                </TableCell>
                <TableCell>
                  <span className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`View ${role.name}`}
                      onClick={() => onOpen({ mode: 'view', role })}
                    >
                      <Eye aria-hidden="true" />
                      View
                    </Button>
                    {rights.canEdit(role) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Edit ${role.name}`}
                        title="Edit"
                        onClick={() => onOpen({ mode: 'edit', role })}
                      >
                        <Pencil aria-hidden="true" />
                      </Button>
                    )}
                    {rights.canDelete(role) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        aria-label={`Delete ${role.name}`}
                        title="Delete"
                        onClick={() => onOpen({ mode: 'delete', role })}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    )}
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
