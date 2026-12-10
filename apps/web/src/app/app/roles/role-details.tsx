'use client';

import type { RoleInfo } from '@rentflow/types';
import { Badge, Button, EmptyState } from '@rentflow/ui';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { usePermissions } from '@/lib/queries';
import { groupByModule } from './permission-groups';

interface RoleDetailsProps {
  role: RoleInfo;
  canManage: boolean;
  onEdit: () => void;
  onDelete: () => void;
}

export function RoleDetails({ role, canManage, onEdit, onDelete }: RoleDetailsProps) {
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
        {role.isSystem && <span>· System roles are built in and cannot be changed.</span>}
      </div>

      {groups.length === 0 ? (
        <EmptyState title="This role grants no permissions" />
      ) : (
        groups.map((group) => (
          <section key={group.module} className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">{group.module}</h3>
            <ul className="flex flex-col gap-1.5 text-sm">
              {group.permissions.map((permission) => (
                <li key={permission.key} className="flex flex-wrap items-baseline gap-x-2">
                  <span>{permission.description}</span>
                  <code className="text-xs text-muted-foreground">{permission.key}</code>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      {canManage && !role.isSystem && (
        <div className="flex justify-end gap-2">
          <Button variant="outline" className="text-destructive" onClick={onDelete}>
            Delete
          </Button>
          <Button variant="outline" onClick={onEdit}>
            Edit role
          </Button>
        </div>
      )}
    </div>
  );
}
