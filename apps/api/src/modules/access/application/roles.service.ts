import { Injectable } from '@nestjs/common';
import {
  AuthErrorCodes,
  ErrorCodes,
  PERMISSIONS,
  PERMISSION_KEYS,
  SYSTEM_ROLES,
  isSystemRoleKey,
  type PermissionInfo,
  type RoleInfo,
} from '@rentflow/types';
import {
  customRoleKey,
  type CreateRoleInput,
  type UpdateRoleInput,
  type UpdateRolePermissionsInput,
} from '@rentflow/validation';
import { TenantDb } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { isUniqueViolation } from '../../auth/infrastructure/identity.repository.js';
import { AccessRepository, type RoleRecord } from '../infrastructure/access.repository.js';
import { OWNER_ONLY_PERMISSION, assertCovers, conflict, notFound } from './access-rules.js';

const CANNOT_GRANT_MESSAGE = 'A role can only contain permissions you hold yourself.';

@Injectable()
export class RolesService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessRepository,
    private readonly audit: AuditService,
  ) {}

  /** The permission catalogue. Defined in code; identical for every tenant. */
  permissions(): PermissionInfo[] {
    return PERMISSION_KEYS.map((key) => ({ key, ...PERMISSIONS[key] }));
  }

  list(): Promise<RoleInfo[]> {
    return this.tenantDb.run((tx, tenantId) => this.access.listRoles(tx, tenantId));
  }

  create(principal: Principal, input: CreateRoleInput): Promise<RoleInfo> {
    this.assertAssignable(principal, input.permissions);
    return this.guardDuplicates(() =>
      this.tenantDb.run(async (tx, tenantId) => {
        if (await this.access.roleNameExists(tx, tenantId, input.name)) throw this.nameTaken();
        const id = await this.access.createRole(tx, tenantId, {
          key: customRoleKey(input.name),
          ...input,
        });
        await this.audit.record(tx, {
          action: 'role.created',
          entityType: 'role',
          entityId: id,
          metadata: { name: input.name, permissions: input.permissions },
        });
        return this.reload(tx, tenantId, id);
      }),
    );
  }

  update(principal: Principal, id: string, input: UpdateRoleInput): Promise<RoleInfo> {
    this.assertAssignable(principal, input.permissions);
    return this.guardDuplicates(() =>
      this.tenantDb.run(async (tx, tenantId) => {
        const role = await this.requireCustom(tx, tenantId, id);
        // Editing a role changes what its members can do, so the role as it is
        // now must also be within the actor's own access.
        assertCovers(principal.permissions, role.permissions, CANNOT_GRANT_MESSAGE);
        if (await this.access.roleNameExists(tx, tenantId, input.name, id)) throw this.nameTaken();

        await this.access.updateRole(tx, tenantId, id, input);
        await this.audit.record(tx, {
          action: 'role.updated',
          entityType: 'role',
          entityId: id,
          metadata: {
            name: input.name,
            permissionsBefore: role.permissions,
            permissionsAfter: input.permissions,
          },
        });
        return this.reload(tx, tenantId, id);
      }),
    );
  }

  /**
   * Changes what a built-in role may do. Open on every plan: it is how a
   * business fits the roles it was given to how it works. Owner and
   * Administrator cannot be changed, so the business can always be managed.
   */
  updatePermissions(
    principal: Principal,
    id: string,
    input: UpdateRolePermissionsInput,
  ): Promise<RoleInfo> {
    this.assertAssignable(principal, input.permissions);
    return this.tenantDb.run(async (tx, tenantId) => {
      const role = await this.requireEditableSystem(tx, tenantId, id);
      assertCovers(principal.permissions, role.permissions, CANNOT_GRANT_MESSAGE);
      await this.access.setSystemRolePermissions(tx, tenantId, id, input.permissions, true);
      await this.audit.record(tx, {
        action: 'role.permissions_changed',
        entityType: 'role',
        entityId: id,
        metadata: {
          name: role.name,
          permissionsBefore: role.permissions,
          permissionsAfter: input.permissions,
        },
      });
      return this.reload(tx, tenantId, id);
    });
  }

  /** Puts a built-in role back to the permissions it ships with. */
  resetPermissions(principal: Principal, id: string): Promise<RoleInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const role = await this.requireEditableSystem(tx, tenantId, id);
      const template = isSystemRoleKey(role.key) ? [...SYSTEM_ROLES[role.key].permissions] : [];
      // Resetting hands out the template and takes away what was added: both
      // must be within the actor's own access.
      this.assertAssignable(principal, template);
      assertCovers(principal.permissions, role.permissions, CANNOT_GRANT_MESSAGE);
      await this.access.setSystemRolePermissions(tx, tenantId, id, template, false);
      await this.audit.record(tx, {
        action: 'role.permissions_reset',
        entityType: 'role',
        entityId: id,
        metadata: { name: role.name, permissionsBefore: role.permissions },
      });
      return this.reload(tx, tenantId, id);
    });
  }

  remove(principal: Principal, id: string): Promise<void> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const role = await this.requireCustom(tx, tenantId, id);
      assertCovers(principal.permissions, role.permissions, CANNOT_GRANT_MESSAGE);

      const pendingInvitations = await this.access.countPendingInvitationsForRole(tx, tenantId, id);
      if (role.memberCount > 0 || pendingInvitations > 0) {
        throw new AppException(
          409,
          AuthErrorCodes.ROLE_IN_USE,
          'This role is assigned to members or pending invitations. Reassign them first.',
        );
      }
      await this.access.deleteRole(tx, tenantId, id);
      await this.audit.record(tx, {
        action: 'role.deleted',
        entityType: 'role',
        entityId: id,
        metadata: { name: role.name, permissions: role.permissions },
      });
    });
  }

  private assertAssignable(principal: Principal, permissions: readonly string[]): void {
    if (permissions.includes(OWNER_ONLY_PERMISSION)) {
      throw new AppException(422, ErrorCodes.VALIDATION_FAILED, 'The request is invalid.', [
        { path: 'permissions', message: 'Managing owners is reserved for the Owner role' },
      ]);
    }
    assertCovers(principal.permissions, permissions, CANNOT_GRANT_MESSAGE);
  }

  private async requireCustom(
    tx: Parameters<AccessRepository['findRole']>[0],
    tenantId: string,
    id: string,
  ): Promise<RoleRecord> {
    const role = await this.access.findRole(tx, tenantId, id);
    if (!role) throw notFound('That role');
    if (role.isSystem) {
      throw new AppException(
        409,
        AuthErrorCodes.SYSTEM_ROLE,
        'Built-in roles cannot be renamed or deleted. Their permissions can be changed.',
      );
    }
    return role;
  }

  private async requireEditableSystem(
    tx: Parameters<AccessRepository['findRole']>[0],
    tenantId: string,
    id: string,
  ): Promise<RoleRecord> {
    const role = await this.access.findRole(tx, tenantId, id);
    if (!role) throw notFound('That role');
    if (!role.isSystem) {
      throw conflict('This is a custom role. Edit it as a whole instead.');
    }
    if (!role.isEditable) {
      throw new AppException(
        409,
        AuthErrorCodes.SYSTEM_ROLE,
        `The ${role.name} role cannot be changed.`,
      );
    }
    return role;
  }

  private async reload(
    tx: Parameters<AccessRepository['findRole']>[0],
    tenantId: string,
    id: string,
  ): Promise<RoleInfo> {
    const role = await this.access.findRole(tx, tenantId, id);
    if (!role) throw notFound('That role');
    return role;
  }

  private nameTaken(): AppException {
    return conflict('A role with this name already exists.');
  }

  /** Two requests creating the same role at once: the database rejects the second. */
  private async guardDuplicates<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (isUniqueViolation(error)) throw this.nameTaken();
      throw error;
    }
  }
}
