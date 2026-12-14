import { Injectable } from '@nestjs/common';
import { entitledFeatures, entitledStatus } from '@rentflow/database';
import {
  DEFAULT_IDLE_TIMEOUT_SECONDS,
  idleReportSeconds,
  isPermissionKey,
  type AuthContext,
  type FeatureKey,
  type PermissionKey,
  type RoleSummary,
} from '@rentflow/types';
import { LicenceService } from '../../modules/licence/application/licence.service.js';
import { PlatformPrismaService } from '../database/platform-prisma.service.js';
import type { Principal } from '../http/request-context.js';
import { TokenService } from './token.service.js';

/** Why a session was ended, as stored in sessions.revoked_reason. */
export const SESSION_END_REASONS = {
  idle: 'idle',
  signedInElsewhere: 'signed_in_elsewhere',
} as const;

/** Whether nobody has used the app for longer than the time-out, allowing for reports in flight. */
export function isIdle(lastActiveAt: Date, idleTimeoutSeconds: number, now = Date.now()): boolean {
  const allowed = idleTimeoutSeconds + idleReportSeconds(idleTimeoutSeconds) + 5;
  return now - lastActiveAt.getTime() > allowed * 1000;
}

export interface ResolvedSession {
  principal: Principal;
  context: AuthContext;
}

/**
 * Turns a session ID into who the caller is and what they may do, reading the
 * current state from the database. Nothing here is cached or taken from the
 * token, so revocation, suspension, and role changes apply on the next request.
 */
@Injectable()
export class PrincipalService {
  constructor(
    private readonly platform: PlatformPrismaService,
    private readonly tokens: TokenService,
    private readonly licence: LicenceService,
  ) {}

  /** Returns undefined when the session is unknown, revoked, expired, or its user is disabled. */
  async resolve(sessionId: string): Promise<ResolvedSession | undefined> {
    const db = this.platform.client;
    const session = await db.session.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        tenantId: true,
        revokedAt: true,
        expiresAt: true,
        lastActiveAt: true,
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            status: true,
            isPlatformAdmin: true,
            emailVerifiedAt: true,
          },
        },
      },
    });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) return undefined;
    if (session.user.status !== 'ACTIVE') return undefined;

    const memberships = await db.tenantMembership.findMany({
      where: { userId: session.user.id, status: 'ACTIVE', tenant: { status: { not: 'ARCHIVED' } } },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        tenant: {
          select: {
            id: true,
            slug: true,
            name: true,
            currency: true,
            timezone: true,
            status: true,
            subscription: { select: { status: true, plan: { select: { features: true } } } },
            businessSettings: { select: { idleTimeoutSeconds: true } },
          },
        },
        branches: { select: { branchId: true } },
      },
    });

    // The session's tenant counts only while the membership and the tenant are
    // both active. Otherwise the session continues with no tenant at all. A
    // business awaiting approval or suspended is still listed, so the app can
    // say why there is nothing to work in.
    const active = memberships.find(
      (membership) =>
        membership.tenant.id === session.tenantId && membership.tenant.status === 'ACTIVE',
    );
    // Staff working in a business are signed out once they stop using the app
    // for its idle time-out. Customers and platform administrators act in no
    // business here, so the rule never reaches them.
    const idleTimeoutSeconds = active
      ? active.tenant.businessSettings
        ? active.tenant.businessSettings.idleTimeoutSeconds
        : DEFAULT_IDLE_TIMEOUT_SECONDS
      : null;
    if (idleTimeoutSeconds !== null && isIdle(session.lastActiveAt, idleTimeoutSeconds)) {
      await db.session.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: SESSION_END_REASONS.idle },
      });
      return undefined;
    }

    // The plan decides, or on-premises the licence: see entitlements.ts.
    const features: FeatureKey[] = active?.tenant.subscription
      ? entitledFeatures(active.tenant.subscription.plan)
      : [];
    const subscriptionStatus = active?.tenant.subscription
      ? entitledStatus(active.tenant.subscription.status)
      : null;
    const restricted = active?.branches.map((entry) => entry.branchId) ?? [];
    const branchIds = active && restricted.length > 0 ? restricted : null;

    let roles: RoleSummary[] = [];
    let permissions: PermissionKey[] = [];
    if (active) {
      const assigned = await db.userRole.findMany({
        where: { membershipId: active.id, tenantId: active.tenant.id },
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
      });
      roles = assigned.map(({ role }) => ({ id: role.id, key: role.key, name: role.name }));
      permissions = [
        ...new Set(
          assigned.flatMap(({ role }) => role.permissions.map((entry) => entry.permission.key)),
        ),
      ].filter(isPermissionKey);
    }

    const principal: Principal = {
      userId: session.user.id,
      sessionId: session.id,
      email: session.user.email,
      emailVerified: session.user.emailVerifiedAt !== null,
      isPlatformAdmin: session.user.isPlatformAdmin,
      tenantId: active?.tenant.id ?? null,
      membershipId: active?.id ?? null,
      permissions: new Set(permissions),
      subscriptionStatus,
      features: new Set(features),
      branchIds,
    };

    const context: AuthContext = {
      sessionId: session.id,
      user: {
        id: session.user.id,
        email: session.user.email,
        firstName: session.user.firstName,
        lastName: session.user.lastName,
        emailVerified: principal.emailVerified,
        isPlatformAdmin: principal.isPlatformAdmin,
      },
      tenant: active
        ? {
            id: active.tenant.id,
            slug: active.tenant.slug,
            name: active.tenant.name,
            currency: active.tenant.currency,
            timezone: active.tenant.timezone,
          }
        : null,
      roles,
      permissions: permissions.sort(),
      memberships: memberships.map(({ tenant }) => ({
        tenantId: tenant.id,
        tenantSlug: tenant.slug,
        tenantName: tenant.name,
        tenantStatus: tenant.status,
      })),
      subscriptionStatus,
      features,
      branchIds,
      idleTimeoutSeconds,
      deployment: this.licence.deployment(),
      csrfToken: this.tokens.csrfTokenFor(session.id),
    };

    return { principal, context };
  }
}
