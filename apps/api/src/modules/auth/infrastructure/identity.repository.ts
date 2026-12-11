import { Injectable } from '@nestjs/common';
import {
  Prisma,
  loadPlatformSettings,
  provisionSystemRoles,
  provisionTenantDefaults,
} from '@rentflow/database';
import { PlatformPrismaService } from '../../../common/database/platform-prisma.service.js';
import { createCategoryFromTemplate } from '../../catalog/application/apply-category-template.js';
import type { CategoryTemplate } from '../../catalog/application/category-templates.js';

export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MINUTES = 15;

export type VerificationPurpose = 'EMAIL_VERIFICATION' | 'PASSWORD_RESET';

export interface AuditStamp {
  ip?: string;
  requestId?: string;
}

export interface NewTenantOwner {
  businessName: string;
  slug: string;
  currency: string;
  timezone: string;
  email: string;
  firstName: string;
  lastName: string;
  passwordHash: string;
  /** Ready-made categories for what the business said it rents out. Left out: none. */
  categoryTemplates?: CategoryTemplate[];
}

/** True when `error` is a unique-constraint violation, optionally on a given column. */
export function isUniqueViolation(error: unknown, column?: string): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
    return false;
  }
  return column === undefined || JSON.stringify(error.meta ?? {}).includes(column);
}

/**
 * Users, tenants at creation, one-time tokens, and invitations looked up by
 * token. These are identity operations that cross tenant boundaries by nature,
 * so they use the platform connection.
 */
@Injectable()
export class IdentityRepository {
  constructor(private readonly platform: PlatformPrismaService) {}

  private get db() {
    return this.platform.client;
  }

  findUserByEmail(email: string) {
    return this.db.user.findUnique({ where: { email } });
  }

  findUserById(id: string) {
    return this.db.user.findUnique({ where: { id } });
  }

  async slugExists(slug: string): Promise<boolean> {
    return (await this.db.tenant.count({ where: { slug } })) > 0;
  }

  /**
   * Creates a business with everything it needs to operate — system roles, its
   * owner, a subscription, a default branch, settings, and a category for each
   * kind of rental it chose — in one transaction.
   * When the platform requires approval the business starts PENDING.
   */
  registerTenantOwner(input: NewTenantOwner, stamp: AuditStamp) {
    return this.db.$transaction(async (tx) => {
      const { tenantApprovalRequired } = await loadPlatformSettings(tx);
      const now = new Date();
      const tenant = await tx.tenant.create({
        data: {
          status: tenantApprovalRequired ? 'PENDING' : 'ACTIVE',
          approvedAt: tenantApprovalRequired ? null : now,
          name: input.businessName,
          slug: input.slug,
          currency: input.currency,
          timezone: input.timezone,
        },
        select: { id: true },
      });
      const user = await tx.user.create({
        data: {
          email: input.email,
          firstName: input.firstName,
          lastName: input.lastName,
          passwordHash: input.passwordHash,
          lastLoginAt: new Date(),
        },
        select: { id: true, email: true, firstName: true },
      });
      const roleIds = await provisionSystemRoles(tx, tenant.id);
      await provisionTenantDefaults(tx, tenant.id, now);
      const membership = await tx.tenantMembership.create({
        data: { tenantId: tenant.id, userId: user.id },
        select: { id: true },
      });
      await tx.userRole.create({
        data: { tenantId: tenant.id, membershipId: membership.id, roleId: roleIds.TENANT_OWNER },
      });
      for (const template of input.categoryTemplates ?? []) {
        const category = await createCategoryFromTemplate(tx, tenant.id, template);
        await tx.auditLog.create({
          data: {
            tenantId: tenant.id,
            actorUserId: user.id,
            action: 'category.created',
            entityType: 'category',
            entityId: category.id,
            metadata: { name: category.name, template: template.key, atSignUp: true },
            ip: stamp.ip ?? null,
            requestId: stamp.requestId ?? null,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          actorUserId: user.id,
          action: 'tenant.registered',
          entityType: 'tenant',
          entityId: tenant.id,
          metadata: { slug: input.slug, pendingApproval: tenantApprovalRequired },
          ip: stamp.ip ?? null,
          requestId: stamp.requestId ?? null,
        },
      });
      return { tenantId: tenant.id, user, pendingApproval: tenantApprovalRequired };
    });
  }

  /**
   * Counts a failed sign-in and locks the account once the limit is reached.
   * One statement, so concurrent failures cannot under-count.
   */
  async recordFailedLogin(userId: string): Promise<{ locked: boolean }> {
    const rows = await this.db.$queryRaw<{ locked: boolean }[]>`
      UPDATE users
      SET failed_login_count = CASE
            WHEN failed_login_count + 1 >= ${MAX_FAILED_LOGINS} THEN 0
            ELSE failed_login_count + 1
          END,
          locked_until = CASE
            WHEN failed_login_count + 1 >= ${MAX_FAILED_LOGINS}
              THEN now() + make_interval(mins => ${LOCKOUT_MINUTES})
            ELSE locked_until
          END
      WHERE id = ${userId}::uuid
      RETURNING (locked_until IS NOT NULL AND locked_until > now()) AS locked`;
    return { locked: rows[0]?.locked ?? false };
  }

  async recordSuccessfulLogin(userId: string): Promise<void> {
    await this.db.user.update({
      where: { id: userId },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
  }

  async recordLoginAttempt(input: {
    userId: string | null;
    email: string;
    succeeded: boolean;
    reason?: string;
    ip?: string;
    userAgent?: string;
  }): Promise<void> {
    await this.db.loginHistory.create({
      data: {
        userId: input.userId,
        email: input.email,
        succeeded: input.succeeded,
        reason: input.reason ?? null,
        ip: input.ip ?? null,
        userAgent: input.userAgent ?? null,
      },
    });
  }

  /** The tenant a new session starts in: the user's oldest usable membership. */
  async defaultTenantId(userId: string): Promise<string | null> {
    const membership = await this.db.tenantMembership.findFirst({
      where: { userId, status: 'ACTIVE', tenant: { status: 'ACTIVE' } },
      orderBy: { createdAt: 'asc' },
      select: { tenantId: true },
    });
    return membership?.tenantId ?? null;
  }

  /**
   * Whether the user belongs to businesses but is not an active member of any
   * that still exists. A business awaiting approval or suspended does not
   * count against them: they may sign in and be told what is happening.
   */
  async isShutOutEverywhere(userId: string): Promise<boolean> {
    const [all, usable] = await Promise.all([
      this.db.tenantMembership.count({ where: { userId } }),
      this.db.tenantMembership.count({
        where: { userId, status: 'ACTIVE', tenant: { status: { not: 'ARCHIVED' } } },
      }),
    ]);
    return all > 0 && usable === 0;
  }

  async isActiveMember(userId: string, tenantId: string): Promise<boolean> {
    const count = await this.db.tenantMembership.count({
      where: { userId, tenantId, status: 'ACTIVE', tenant: { status: 'ACTIVE' } },
    });
    return count > 0;
  }

  // --- One-time tokens -------------------------------------------------------

  /** Issues a token and cancels earlier unused ones of the same purpose. */
  async issueVerificationToken(
    userId: string,
    purpose: VerificationPurpose,
    tokenHash: string,
    expiresAt: Date,
  ): Promise<void> {
    await this.db.$transaction([
      this.db.verificationToken.updateMany({
        where: { userId, purpose, usedAt: null },
        data: { usedAt: new Date() },
      }),
      this.db.verificationToken.create({ data: { userId, purpose, tokenHash, expiresAt } }),
    ]);
  }

  /** Atomically spends a token. Returns its user, or undefined if invalid, expired, or used. */
  async consumeVerificationToken(
    tokenHash: string,
    purpose: VerificationPurpose,
  ): Promise<string | undefined> {
    const rows = await this.db.$queryRaw<{ user_id: string }[]>`
      UPDATE verification_tokens
      SET used_at = now()
      WHERE token_hash = ${tokenHash}
        AND purpose = ${purpose}::"VerificationPurpose"
        AND used_at IS NULL
        AND expires_at > now()
      RETURNING user_id`;
    return rows[0]?.user_id;
  }

  async markEmailVerified(userId: string): Promise<void> {
    await this.db.user.updateMany({
      where: { id: userId, emailVerifiedAt: null },
      data: { emailVerifiedAt: new Date() },
    });
  }

  async setName(userId: string, name: { firstName: string; lastName: string }): Promise<void> {
    await this.db.user.update({ where: { id: userId }, data: name });
  }

  async setPassword(userId: string, passwordHash: string): Promise<void> {
    await this.db.user.update({
      where: { id: userId },
      data: {
        passwordHash,
        passwordChangedAt: new Date(),
        failedLoginCount: 0,
        lockedUntil: null,
      },
    });
  }

  // --- Invitations -----------------------------------------------------------

  findInvitationByTokenHash(tokenHash: string) {
    return this.db.userInvitation.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        tenantId: true,
        email: true,
        roleId: true,
        expiresAt: true,
        acceptedAt: true,
        revokedAt: true,
        role: { select: { name: true } },
        tenant: { select: { name: true, status: true } },
      },
    });
  }

  /**
   * Accepts an invitation: creates the user if needed, the membership, and the
   * role assignment. The invitation is claimed first with an atomic UPDATE, so
   * it cannot be accepted twice.
   */
  acceptInvitation(
    invitation: { id: string; tenantId: string; email: string; roleId: string },
    account:
      { existingUserId: string } | { firstName: string; lastName: string; passwordHash: string },
    stamp: AuditStamp,
  ): Promise<{ userId: string } | undefined> {
    return this.db.$transaction(async (tx) => {
      const claimed = await tx.userInvitation.updateMany({
        where: {
          id: invitation.id,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { acceptedAt: new Date() },
      });
      if (claimed.count !== 1) return undefined;

      let userId: string;
      if ('existingUserId' in account) {
        userId = account.existingUserId;
      } else {
        const user = await tx.user.create({
          data: {
            email: invitation.email,
            firstName: account.firstName,
            lastName: account.lastName,
            passwordHash: account.passwordHash,
            // The invitation link was delivered to this address.
            emailVerifiedAt: new Date(),
          },
          select: { id: true },
        });
        userId = user.id;
      }

      const membership = await tx.tenantMembership.upsert({
        where: { tenantId_userId: { tenantId: invitation.tenantId, userId } },
        create: { tenantId: invitation.tenantId, userId },
        update: {},
        select: { id: true },
      });
      await tx.userRole.createMany({
        data: [
          { tenantId: invitation.tenantId, membershipId: membership.id, roleId: invitation.roleId },
        ],
        skipDuplicates: true,
      });
      await tx.auditLog.create({
        data: {
          tenantId: invitation.tenantId,
          actorUserId: userId,
          action: 'invitation.accepted',
          entityType: 'invitation',
          entityId: invitation.id,
          metadata: { membershipId: membership.id, roleId: invitation.roleId },
          ip: stamp.ip ?? null,
          requestId: stamp.requestId ?? null,
        },
      });
      return { userId };
    });
  }
}
