import { Injectable } from '@nestjs/common';
import {
  FIXED_ROLE_KEYS,
  isPermissionKey,
  type PermissionKey,
  type SystemRoleKey,
} from '@rentflow/types';
import type { TenantTx } from '../../../common/database/tenant-db.service.js';

export const OWNER_ROLE_KEY: SystemRoleKey = 'TENANT_OWNER';

const memberSelect = {
  id: true,
  userId: true,
  status: true,
  createdAt: true,
  user: { select: { id: true, email: true, firstName: true, lastName: true } },
  branches: { select: { branchId: true } },
  roles: {
    orderBy: { createdAt: 'asc' },
    select: {
      role: {
        select: {
          id: true,
          key: true,
          name: true,
          permissions: { select: { permission: { select: { key: true } } } },
        },
      },
    },
  },
} as const;

const roleSelect = {
  id: true,
  key: true,
  name: true,
  description: true,
  isSystem: true,
  customizedAt: true,
  permissions: { select: { permission: { select: { key: true } } } },
  _count: { select: { userRoles: true } },
} as const;

const invitationSelect = {
  id: true,
  email: true,
  createdAt: true,
  expiresAt: true,
  acceptedAt: true,
  revokedAt: true,
  role: { select: { id: true, key: true, name: true } },
} as const;

export interface RoleRecord {
  id: string;
  key: string;
  name: string;
  description: string;
  isSystem: boolean;
  isCustomized: boolean;
  isEditable: boolean;
  permissions: PermissionKey[];
  memberCount: number;
}

export interface MemberRecord {
  id: string;
  userId: string;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt: Date;
  user: { id: string; email: string; firstName: string; lastName: string };
  /** Empty means every branch. */
  branchIds: string[];
  roles: { id: string; key: string; name: string; permissions: PermissionKey[] }[];
}

type PermissionLinks = { permission: { key: string } }[];
const keysOf = (links: PermissionLinks): PermissionKey[] =>
  links.map((link) => link.permission.key).filter(isPermissionKey);

/**
 * Persistence for memberships, roles, and invitations of one tenant. Every
 * method takes the tenant transaction from TenantDb, so row-level security
 * applies, and still filters by `tenantId` itself.
 */
@Injectable()
export class AccessRepository {
  // --- Members ---------------------------------------------------------------

  async listMembers(tx: TenantTx, tenantId: string): Promise<MemberRecord[]> {
    const rows = await tx.tenantMembership.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'asc' },
      select: memberSelect,
    });
    return rows.map((row) => this.toMember(row));
  }

  async findMember(tx: TenantTx, tenantId: string, id: string): Promise<MemberRecord | undefined> {
    const row = await tx.tenantMembership.findFirst({
      where: { tenantId, id },
      select: memberSelect,
    });
    return row ? this.toMember(row) : undefined;
  }

  async isMemberEmail(tx: TenantTx, tenantId: string, email: string): Promise<boolean> {
    return (await tx.tenantMembership.count({ where: { tenantId, user: { email } } })) > 0;
  }

  async replaceMemberRoles(
    tx: TenantTx,
    tenantId: string,
    membershipId: string,
    roleIds: readonly string[],
  ): Promise<void> {
    await tx.userRole.deleteMany({
      where: { tenantId, membershipId, roleId: { notIn: [...roleIds] } },
    });
    await tx.userRole.createMany({
      data: roleIds.map((roleId) => ({ tenantId, membershipId, roleId })),
      skipDuplicates: true,
    });
  }

  /** Branches of this tenant among `ids` that exist and are active. */
  async countActiveBranches(tx: TenantTx, tenantId: string, ids: readonly string[]) {
    return tx.branch.count({ where: { tenantId, id: { in: [...ids] }, status: 'ACTIVE' } });
  }

  async replaceMemberBranches(
    tx: TenantTx,
    tenantId: string,
    membershipId: string,
    branchIds: readonly string[],
  ): Promise<void> {
    await tx.membershipBranch.deleteMany({
      where: { tenantId, membershipId, branchId: { notIn: [...branchIds] } },
    });
    await tx.membershipBranch.createMany({
      data: branchIds.map((branchId) => ({ tenantId, membershipId, branchId })),
      skipDuplicates: true,
    });
  }

  async setMemberStatus(
    tx: TenantTx,
    tenantId: string,
    id: string,
    status: 'ACTIVE' | 'SUSPENDED',
  ): Promise<void> {
    await tx.tenantMembership.updateMany({ where: { tenantId, id }, data: { status } });
  }

  async deleteMember(tx: TenantTx, tenantId: string, id: string): Promise<void> {
    await tx.tenantMembership.deleteMany({ where: { tenantId, id } });
  }

  /**
   * Locks the tenant's OWNER role row and counts active owners. Holding the
   * lock until commit makes "is this the last owner?" safe when two owners
   * act on each other at the same moment.
   */
  async lockAndCountActiveOwners(tx: TenantTx, tenantId: string): Promise<number> {
    await tx.$queryRaw`
      SELECT id FROM roles
      WHERE tenant_id = ${tenantId}::uuid AND key = ${OWNER_ROLE_KEY} AND is_system
      FOR UPDATE`;
    return tx.tenantMembership.count({
      where: {
        tenantId,
        status: 'ACTIVE',
        roles: { some: { role: { key: OWNER_ROLE_KEY, isSystem: true } } },
      },
    });
  }

  // --- Roles -----------------------------------------------------------------

  async listRoles(tx: TenantTx, tenantId: string): Promise<RoleRecord[]> {
    const rows = await tx.role.findMany({
      where: { tenantId },
      orderBy: [{ isSystem: 'desc' }, { createdAt: 'asc' }, { name: 'asc' }],
      select: roleSelect,
    });
    return rows.map((row) => this.toRole(row));
  }

  async findRoles(tx: TenantTx, tenantId: string, ids: readonly string[]): Promise<RoleRecord[]> {
    const rows = await tx.role.findMany({
      where: { tenantId, id: { in: [...ids] } },
      select: roleSelect,
    });
    return rows.map((row) => this.toRole(row));
  }

  async findRole(tx: TenantTx, tenantId: string, id: string): Promise<RoleRecord | undefined> {
    return (await this.findRoles(tx, tenantId, [id]))[0];
  }

  async createRole(
    tx: TenantTx,
    tenantId: string,
    input: { key: string; name: string; description: string; permissions: readonly string[] },
  ): Promise<string> {
    const role = await tx.role.create({
      data: { tenantId, key: input.key, name: input.name, description: input.description },
      select: { id: true },
    });
    await this.setRolePermissions(tx, tenantId, role.id, input.permissions);
    return role.id;
  }

  async updateRole(
    tx: TenantTx,
    tenantId: string,
    id: string,
    input: { name: string; description: string; permissions: readonly string[] },
  ): Promise<void> {
    await tx.role.updateMany({
      where: { tenantId, id, isSystem: false },
      data: { name: input.name, description: input.description },
    });
    await this.setRolePermissions(tx, tenantId, id, input.permissions);
  }

  /** Replaces a built-in role's permissions. `customized` false means back to the template. */
  async setSystemRolePermissions(
    tx: TenantTx,
    tenantId: string,
    id: string,
    permissions: readonly string[],
    customized: boolean,
  ): Promise<void> {
    await tx.role.updateMany({
      where: { tenantId, id, isSystem: true },
      data: { customizedAt: customized ? new Date() : null },
    });
    await this.setRolePermissions(tx, tenantId, id, permissions);
  }

  async deleteRole(tx: TenantTx, tenantId: string, id: string): Promise<void> {
    await tx.role.deleteMany({ where: { tenantId, id, isSystem: false } });
  }

  async roleNameExists(
    tx: TenantTx,
    tenantId: string,
    name: string,
    exceptId?: string,
  ): Promise<boolean> {
    const count = await tx.role.count({
      where: {
        tenantId,
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
    });
    return count > 0;
  }

  async countPendingInvitationsForRole(
    tx: TenantTx,
    tenantId: string,
    roleId: string,
  ): Promise<number> {
    return tx.userInvitation.count({
      where: { tenantId, roleId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
    });
  }

  private async setRolePermissions(
    tx: TenantTx,
    tenantId: string,
    roleId: string,
    keys: readonly string[],
  ): Promise<void> {
    const permissions = await tx.permission.findMany({
      where: { key: { in: [...keys] } },
      select: { id: true },
    });
    const ids = permissions.map((permission) => permission.id);
    await tx.rolePermission.deleteMany({
      where: { tenantId, roleId, permissionId: { notIn: ids } },
    });
    await tx.rolePermission.createMany({
      data: ids.map((permissionId) => ({ tenantId, roleId, permissionId })),
      skipDuplicates: true,
    });
  }

  // --- Invitations -----------------------------------------------------------

  listInvitations(tx: TenantTx, tenantId: string) {
    return tx.userInvitation.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: invitationSelect,
    });
  }

  async hasPendingInvitation(tx: TenantTx, tenantId: string, email: string): Promise<boolean> {
    const count = await tx.userInvitation.count({
      where: { tenantId, email, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
    });
    return count > 0;
  }

  createInvitation(
    tx: TenantTx,
    tenantId: string,
    input: {
      email: string;
      roleId: string;
      tokenHash: string;
      invitedById: string;
      expiresAt: Date;
    },
  ) {
    return tx.userInvitation.create({ data: { tenantId, ...input }, select: invitationSelect });
  }

  /** Revokes a pending invitation. Returns false when there was none to revoke. */
  async revokeInvitation(tx: TenantTx, tenantId: string, id: string): Promise<boolean> {
    const result = await tx.userInvitation.updateMany({
      where: { tenantId, id, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return result.count === 1;
  }

  // --- Lookups ---------------------------------------------------------------

  async tenantName(tx: TenantTx, tenantId: string): Promise<string> {
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { name: true } });
    return tenant?.name ?? '';
  }

  async userName(tx: TenantTx, userId: string): Promise<string> {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { firstName: true, lastName: true },
    });
    return user ? `${user.firstName} ${user.lastName}`.trim() : '';
  }

  // --- Mapping ---------------------------------------------------------------

  private toRole(row: {
    id: string;
    key: string;
    name: string;
    description: string;
    isSystem: boolean;
    customizedAt: Date | null;
    permissions: PermissionLinks;
    _count: { userRoles: number };
  }): RoleRecord {
    return {
      id: row.id,
      key: row.key,
      name: row.name,
      description: row.description,
      isSystem: row.isSystem,
      isCustomized: row.isSystem && row.customizedAt !== null,
      isEditable: !(row.isSystem && (FIXED_ROLE_KEYS as readonly string[]).includes(row.key)),
      permissions: keysOf(row.permissions).sort(),
      memberCount: row._count.userRoles,
    };
  }

  private toMember(row: {
    id: string;
    userId: string;
    status: 'ACTIVE' | 'SUSPENDED';
    createdAt: Date;
    user: MemberRecord['user'];
    branches: { branchId: string }[];
    roles: { role: { id: string; key: string; name: string; permissions: PermissionLinks } }[];
  }): MemberRecord {
    return {
      id: row.id,
      userId: row.userId,
      status: row.status,
      createdAt: row.createdAt,
      user: row.user,
      branchIds: row.branches.map((entry) => entry.branchId),
      roles: row.roles.map(({ role }) => ({
        id: role.id,
        key: role.key,
        name: role.name,
        permissions: keysOf(role.permissions),
      })),
    };
  }
}
