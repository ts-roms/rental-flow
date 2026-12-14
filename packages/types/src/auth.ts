import type { PermissionKey } from './access.js';
import type { FeatureKey, SubscriptionStatus, TenantStatus } from './saas.js';
import type { DeploymentInfo } from './licence.js';

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  emailVerified: boolean;
  isPlatformAdmin: boolean;
}

export interface AuthTenant {
  id: string;
  slug: string;
  name: string;
  currency: string;
  timezone: string;
}

export interface RoleSummary {
  id: string;
  key: string;
  name: string;
}

export interface MembershipSummary {
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  /** A business that is not ACTIVE is listed but cannot be worked in. */
  tenantStatus: TenantStatus;
}

/**
 * Everything the client needs to know about the signed-in session.
 * Returned by register, login, refresh, me, switch-tenant, and accept-invitation.
 */
export interface AuthContext {
  sessionId: string;
  user: AuthUser;
  /** The tenant this session acts in. Null for a platform administrator with no tenant. */
  tenant: AuthTenant | null;
  roles: RoleSummary[];
  permissions: PermissionKey[];
  /** Every business the user belongs to, including ones awaiting approval or suspended. */
  memberships: MembershipSummary[];
  /** Subscription state of the current tenant. Null when there is no tenant. */
  subscriptionStatus: SubscriptionStatus | null;
  /** Features the current tenant's plan unlocks. */
  features: FeatureKey[];
  /** Branches this member is restricted to. Null means every branch. */
  branchIds: string[] | null;
  /**
   * Seconds without using the app before the business signs this person out.
   * Null when the session acts in no business, or the business has no time-out.
   */
  idleTimeoutSeconds: number | null;
  /** Hosted service or a customer's own server, and there the state of its licence. */
  deployment: DeploymentInfo;
  /** Send as `X-CSRF-Token` on every state-changing request. */
  csrfToken: string;
}

export interface SessionInfo {
  id: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

export type MemberStatus = 'ACTIVE' | 'SUSPENDED';

export interface MemberInfo {
  /** Membership ID. */
  id: string;
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  status: MemberStatus;
  roles: RoleSummary[];
  /** Branches the member is restricted to. Empty means every branch. */
  branchIds: string[];
  joinedAt: string;
  isSelf: boolean;
}

export interface RoleInfo {
  id: string;
  key: string;
  name: string;
  description: string;
  isSystem: boolean;
  /** A built-in role whose permissions this business has changed from the default. */
  isCustomized: boolean;
  /** Whether its permissions can be changed at all: Owner and Administrator never can. */
  isEditable: boolean;
  permissions: PermissionKey[];
  memberCount: number;
}

export interface PermissionInfo {
  key: PermissionKey;
  module: string;
  description: string;
}

export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';

export interface InvitationInfo {
  id: string;
  email: string;
  role: RoleSummary;
  status: InvitationStatus;
  createdAt: string;
  expiresAt: string;
}

/** What an invited person sees before accepting. */
export interface InvitationPreview {
  tenantName: string;
  email: string;
  roleName: string;
  /** True when the email already has an account, which must then confirm its password. */
  userExists: boolean;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actor: { id: string; name: string; email: string } | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  createdAt: string;
}

/** Error codes specific to authentication and authorisation. */
export const AuthErrorCodes = {
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
  /** The session ended because the same person signed in on another device. */
  SIGNED_IN_ELSEWHERE: 'SIGNED_IN_ELSEWHERE',
  /** The session ended because nobody used the app for the business's idle time-out. */
  IDLE_TIMEOUT: 'IDLE_TIMEOUT',
  REFRESH_TOKEN_REUSED: 'REFRESH_TOKEN_REUSED',
  REFRESH_IN_PROGRESS: 'REFRESH_IN_PROGRESS',
  CSRF_FAILED: 'CSRF_FAILED',
  ORIGIN_NOT_ALLOWED: 'ORIGIN_NOT_ALLOWED',
  EMAIL_TAKEN: 'EMAIL_TAKEN',
  TOKEN_INVALID: 'TOKEN_INVALID',
  TENANT_UNAVAILABLE: 'TENANT_UNAVAILABLE',
  NO_TENANT_CONTEXT: 'NO_TENANT_CONTEXT',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  CANNOT_GRANT: 'CANNOT_GRANT',
  LAST_OWNER: 'LAST_OWNER',
  ROLE_IN_USE: 'ROLE_IN_USE',
  SYSTEM_ROLE: 'SYSTEM_ROLE',
} as const;
