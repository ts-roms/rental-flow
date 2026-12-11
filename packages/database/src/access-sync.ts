import {
  PERMISSIONS,
  PERMISSION_KEYS,
  SYSTEM_ROLES,
  SYSTEM_ROLE_KEYS,
  type SystemRoleKey,
} from '@rentflow/types';
import type { Prisma, PrismaClient } from './generated/client.js';

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Makes the database match the permission catalogue and system-role templates
 * defined in code. Idempotent; run on every deploy (`pnpm db:seed`).
 *
 * A built-in role whose permissions a business has changed is left as that
 * business set it: it does not gain permissions added to the template later.
 *
 * Must run on the platform connection: it writes the `permissions` table and
 * updates system roles across all tenants.
 */
export async function syncAccessCatalogue(db: Db): Promise<void> {
  await db.permission.createMany({
    data: PERMISSION_KEYS.map((key) => ({ key, ...PERMISSIONS[key] })),
    skipDuplicates: true,
  });
  for (const key of PERMISSION_KEYS) {
    await db.permission.updateMany({ where: { key }, data: PERMISSIONS[key] });
  }
  // A permission removed from code is removed everywhere (cascades to role_permissions).
  await db.permission.deleteMany({ where: { key: { notIn: PERMISSION_KEYS } } });

  for (const roleKey of SYSTEM_ROLE_KEYS) {
    const keys = [...SYSTEM_ROLES[roleKey].permissions];
    await db.$executeRaw`
      INSERT INTO role_permissions (tenant_id, role_id, permission_id)
      SELECT r.tenant_id, r.id, p.id
      FROM roles r
      JOIN permissions p ON p.key = ANY(${keys}::text[])
      WHERE r.is_system AND r.key = ${roleKey} AND r.customized_at IS NULL
      ON CONFLICT DO NOTHING`;
    await db.$executeRaw`
      DELETE FROM role_permissions rp
      USING roles r, permissions p
      WHERE rp.role_id = r.id
        AND rp.permission_id = p.id
        AND r.is_system AND r.key = ${roleKey} AND r.customized_at IS NULL
        AND NOT (p.key = ANY(${keys}::text[]))`;
  }
}

/**
 * Creates the system roles for a new tenant and returns their IDs by key.
 * Call inside the transaction that creates the tenant.
 */
export async function provisionSystemRoles(
  db: Db,
  tenantId: string,
): Promise<Record<SystemRoleKey, string>> {
  const permissions = await db.permission.findMany({ select: { id: true, key: true } });
  const permissionIdByKey = new Map(permissions.map((p) => [p.key, p.id]));
  const roleIdByKey = {} as Record<SystemRoleKey, string>;

  for (const key of SYSTEM_ROLE_KEYS) {
    const template = SYSTEM_ROLES[key];
    const role = await db.role.create({
      data: {
        tenantId,
        key,
        name: template.name,
        description: template.description,
        isSystem: true,
      },
      select: { id: true },
    });
    roleIdByKey[key] = role.id;

    const rows = template.permissions.map((permissionKey) => {
      const permissionId = permissionIdByKey.get(permissionKey);
      if (!permissionId) {
        throw new Error(
          `Permission "${permissionKey}" is not in the database. Run "pnpm db:seed" first.`,
        );
      }
      return { tenantId, roleId: role.id, permissionId };
    });
    if (rows.length > 0) await db.rolePermission.createMany({ data: rows });
  }
  return roleIdByKey;
}
