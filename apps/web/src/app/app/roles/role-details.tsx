'use client';

import type { RoleInfo } from '@rentflow/types';
import { Badge, Button, EmptyState } from '@rentflow/ui';
import { Check, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { usePermissions } from '@/lib/queries';
import { groupByModule } from './permission-groups';

interface RoleDetailsProps {
  role: RoleInfo;
  canEdit: boolean;
  canDelete: boolean;
  /** Offered for a built-in role whose permissions were changed. */
  canReset: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onReset: () => void;
}

export function RoleDetails({
  role,
  canEdit,
  canDelete,
  canReset,
  onEdit,
  onDelete,
  onReset,
}: RoleDetailsProps) {
  const permissions = usePermissions();

  if (permissions.isPending) return <RowsSkeleton label="Loading permissions" />;
  if (permissions.isError) {
    return (
      <ErrorState
        subject="the permissions"
        error={permissions.error}
        onRetry={() => void permissions.refetch()}
        retrying={permissions.isFetching}
      />
    );
  }

  const held = new Set<string>(role.permissions);
  const groups = groupByModule(permissions.data.filter((permission) => held.has(permission.key)));

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        {role.isSystem ? <Badge>System</Badge> : <Badge variant="info">Custom</Badge>}
        <span>
          {role.memberCount} {role.memberCount === 1 ? 'member' : 'members'}
        </span>
        {role.isCustomized && <Badge variant="warning">Changed</Badge>}
        {role.isSystem && !role.isEditable && (
          <span>· This role is built in and cannot be changed.</span>
        )}
        {role.isSystem && role.isEditable && (
          <span>
            · Built in.{' '}
            {role.isCustomized
              ? 'Its permissions were changed by your business.'
              : 'Its permissions can be changed.'}
          </span>
        )}
      </div>

      {groups.length === 0 ? (
        <EmptyState title="This role grants no permissions" />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {groups.map((group) => (
            <section
              key={group.module}
              className="flex flex-col gap-2 rounded-xl border border-border p-3"
            >
              <h3 className="flex items-center justify-between gap-2 text-sm font-semibold">
                {group.module}
                <span className="rounded-full bg-muted px-2 py-px text-xs font-medium tabular-nums text-muted-foreground">
                  {group.permissions.length}
                </span>
              </h3>
              <ul className="flex flex-col gap-1.5 text-sm">
                {group.permissions.map((permission) => (
                  <li key={permission.key} className="flex items-start gap-2">
                    <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
                    <span className="flex flex-col">
                      <span>{permission.description}</span>
                      <code className="text-xs text-muted-foreground">{permission.key}</code>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {(canEdit || canDelete || canReset) && (
        <div className="flex flex-wrap justify-end gap-2">
          {canDelete && (
            <Button variant="outline" className="text-destructive" onClick={onDelete}>
              <Trash2 aria-hidden="true" />
              Delete
            </Button>
          )}
          {canReset && (
            <Button variant="outline" onClick={onReset}>
              <RotateCcw aria-hidden="true" />
              Reset to default
            </Button>
          )}
          {canEdit && (
            <Button onClick={onEdit}>
              <Pencil aria-hidden="true" />
              {role.isSystem ? 'Edit permissions' : 'Edit role'}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
