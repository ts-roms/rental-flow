import type { PermissionInfo } from '@rentflow/types';

export interface PermissionGroup {
  module: string;
  permissions: PermissionInfo[];
}

/** Groups permissions by module, keeping the order in which the API lists them. */
export function groupByModule(permissions: readonly PermissionInfo[]): PermissionGroup[] {
  const groups = new Map<string, PermissionInfo[]>();
  for (const permission of permissions) {
    const group = groups.get(permission.module);
    if (group) group.push(permission);
    else groups.set(permission.module, [permission]);
  }
  return Array.from(groups, ([module, items]) => ({ module, permissions: items }));
}
