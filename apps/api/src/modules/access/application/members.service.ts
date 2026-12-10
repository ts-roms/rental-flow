import { Injectable } from '@nestjs/common';
import { ErrorCodes, type MemberInfo } from '@rentflow/types';
import type {
  UpdateMemberBranchesInput,
  UpdateMemberRolesInput,
  UpdateMemberStatusInput,
} from '@rentflow/validation';
import { TenantDb } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { AccessRepository, type MemberRecord } from '../infrastructure/access.repository.js';
import { assertCovers, conflict, hasOwnerRole, lastOwner, notFound } from './access-rules.js';

const permissionsOf = (roles: readonly { permissions: readonly string[] }[]): string[] => [
  ...new Set(roles.flatMap((role) => role.permissions)),
];

@Injectable()
export class MembersService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessRepository,
    private readonly audit: AuditService,
  ) {}

  list(principal: Principal): Promise<MemberInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const members = await this.access.listMembers(tx, tenantId);
      return members.map((member) => this.toInfo(member, principal));
    });
  }

  updateRoles(
    principal: Principal,
    id: string,
    input: UpdateMemberRolesInput,
  ): Promise<MemberInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const member = await this.access.findMember(tx, tenantId, id);
      if (!member) throw notFound('That member');

      const roles = await this.access.findRoles(tx, tenantId, input.roleIds);
      if (roles.length !== input.roleIds.length) {
        throw new AppException(422, ErrorCodes.VALIDATION_FAILED, 'The request is invalid.', [
          { path: 'roleIds', message: 'One or more roles do not exist' },
        ]);
      }

      // Both what is taken away and what is given must be within the actor's own access.
      assertCovers(
        principal.permissions,
        [...permissionsOf(member.roles), ...permissionsOf(roles)],
        'You can only assign or remove roles whose permissions you hold yourself.',
      );

      if (hasOwnerRole(member.roles) && !hasOwnerRole(roles) && member.status === 'ACTIVE') {
        if ((await this.access.lockAndCountActiveOwners(tx, tenantId)) <= 1) throw lastOwner();
      }

      await this.access.replaceMemberRoles(tx, tenantId, member.id, input.roleIds);
      await this.audit.record(tx, {
        action: 'member.roles_changed',
        entityType: 'membership',
        entityId: member.id,
        metadata: {
          userId: member.userId,
          from: member.roles.map((role) => role.key),
          to: roles.map((role) => role.key),
        },
      });
      return this.reload(tx, tenantId, member.id, principal);
    });
  }

  /**
   * Restricts a member to some branches, or (with an empty list) lifts the
   * restriction. Later phases use this to scope bookings, inventory, and
   * payments to the member's branches.
   */
  updateBranches(
    principal: Principal,
    id: string,
    input: UpdateMemberBranchesInput,
  ): Promise<MemberInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const member = await this.access.findMember(tx, tenantId, id);
      if (!member) throw notFound('That member');
      assertCovers(
        principal.permissions,
        permissionsOf(member.roles),
        'You cannot change branch access for a member who has more access than you.',
      );
      // Someone restricted to branches cannot hand out access beyond them.
      const own = principal.branchIds;
      if (own && (input.branchIds.length === 0 || input.branchIds.some((b) => !own.includes(b)))) {
        throw new AppException(
          403,
          'CANNOT_GRANT',
          'You can only give access to branches you can work in yourself.',
        );
      }
      const found = await this.access.countActiveBranches(tx, tenantId, input.branchIds);
      if (found !== input.branchIds.length) {
        throw new AppException(422, ErrorCodes.VALIDATION_FAILED, 'The request is invalid.', [
          { path: 'branchIds', message: 'One or more branches do not exist or are inactive' },
        ]);
      }
      await this.access.replaceMemberBranches(tx, tenantId, member.id, input.branchIds);
      await this.audit.record(tx, {
        action: 'member.branches_changed',
        entityType: 'membership',
        entityId: member.id,
        metadata: { userId: member.userId, from: member.branchIds, to: input.branchIds },
      });
      return this.reload(tx, tenantId, member.id, principal);
    });
  }

  updateStatus(
    principal: Principal,
    id: string,
    input: UpdateMemberStatusInput,
  ): Promise<MemberInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const member = await this.requireOther(tx, tenantId, id, principal, 'suspend');
      if (member.status === input.status) return this.toInfo(member, principal);

      if (input.status === 'SUSPENDED' && hasOwnerRole(member.roles)) {
        if ((await this.access.lockAndCountActiveOwners(tx, tenantId)) <= 1) throw lastOwner();
      }

      await this.access.setMemberStatus(tx, tenantId, member.id, input.status);
      await this.audit.record(tx, {
        action: input.status === 'SUSPENDED' ? 'member.suspended' : 'member.reactivated',
        entityType: 'membership',
        entityId: member.id,
        metadata: { userId: member.userId },
      });
      return this.reload(tx, tenantId, member.id, principal);
    });
  }

  remove(principal: Principal, id: string): Promise<void> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const member = await this.requireOther(tx, tenantId, id, principal, 'remove');

      if (hasOwnerRole(member.roles) && member.status === 'ACTIVE') {
        if ((await this.access.lockAndCountActiveOwners(tx, tenantId)) <= 1) throw lastOwner();
      }

      await this.access.deleteMember(tx, tenantId, member.id);
      await this.audit.record(tx, {
        action: 'member.removed',
        entityType: 'membership',
        entityId: member.id,
        metadata: { userId: member.userId, roles: member.roles.map((role) => role.key) },
      });
    });
  }

  /** Loads a member the actor is allowed to act on: someone else, with no more access than the actor. */
  private async requireOther(
    tx: Parameters<AccessRepository['findMember']>[0],
    tenantId: string,
    id: string,
    principal: Principal,
    verb: 'suspend' | 'remove',
  ): Promise<MemberRecord> {
    const member = await this.access.findMember(tx, tenantId, id);
    if (!member) throw notFound('That member');
    if (member.userId === principal.userId) {
      throw conflict(`You cannot ${verb} your own membership.`);
    }
    assertCovers(
      principal.permissions,
      permissionsOf(member.roles),
      `You cannot ${verb} a member who has more access than you.`,
    );
    return member;
  }

  private async reload(
    tx: Parameters<AccessRepository['findMember']>[0],
    tenantId: string,
    id: string,
    principal: Principal,
  ): Promise<MemberInfo> {
    const member = await this.access.findMember(tx, tenantId, id);
    if (!member) throw notFound('That member');
    return this.toInfo(member, principal);
  }

  private toInfo(member: MemberRecord, principal: Principal): MemberInfo {
    return {
      id: member.id,
      userId: member.userId,
      email: member.user.email,
      firstName: member.user.firstName,
      lastName: member.user.lastName,
      status: member.status,
      roles: member.roles.map((role) => ({ id: role.id, key: role.key, name: role.name })),
      branchIds: member.branchIds,
      joinedAt: member.createdAt.toISOString(),
      isSelf: member.userId === principal.userId,
    };
  }
}
