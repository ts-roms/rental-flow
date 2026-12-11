'use client';

import {
  Badge,
  Button,
  Card,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { UserCog } from 'lucide-react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { useRoles } from '@/lib/queries';
import type { RolePanel, RoleRights } from './roles';

interface RolesTableProps {
  rights: RoleRights;
  onOpen: (panel: RolePanel) => void;
}

export function RolesTable({ rights, onOpen }: RolesTableProps) {
  const roles = useRoles();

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
    <Card>
      <Table>
        <TableHeader>
          <TableRow>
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
              <TableCell className="whitespace-nowrap font-medium">{role.name}</TableCell>
              <TableCell>
                <span className="flex flex-wrap gap-1.5">
                  {role.isSystem ? <Badge>System</Badge> : <Badge variant="info">Custom</Badge>}
                  {role.isCustomized && <Badge variant="warning">Changed</Badge>}
                </span>
              </TableCell>
              <TableCell className="min-w-56 text-muted-foreground">{role.description}</TableCell>
              <TableCell className="text-right tabular-nums">{role.memberCount}</TableCell>
              <TableCell className="text-right tabular-nums">{role.permissions.length}</TableCell>
              <TableCell>
                <span className="flex justify-end gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`View ${role.name}`}
                    onClick={() => onOpen({ mode: 'view', role })}
                  >
                    View
                  </Button>
                  {rights.canEdit(role) && (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`Edit ${role.name}`}
                      onClick={() => onOpen({ mode: 'edit', role })}
                    >
                      Edit
                    </Button>
                  )}
                  {rights.canDelete(role) && (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-destructive"
                        aria-label={`Delete ${role.name}`}
                        onClick={() => onOpen({ mode: 'delete', role })}
                      >
                        Delete
                      </Button>
                    </>
                  )}
                </span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
