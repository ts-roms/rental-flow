import { SetMetadata, createParamDecorator } from '@nestjs/common';
import type { FeatureKey, PermissionKey } from '@rentflow/types';
import { AppException } from '../http/app.exception.js';
import { currentRequestContext, type Principal } from '../http/request-context.js';

export const IS_PUBLIC = 'security:public';
export const REQUIRED_PERMISSIONS = 'security:permissions';
export const RATE_LIMITS = 'security:rate-limits';
export const PLATFORM_ADMIN_ONLY = 'security:platform-admin';
export const REQUIRED_FEATURE = 'security:feature';
export const ALLOW_INACTIVE_SUBSCRIPTION = 'security:allow-inactive-subscription';

/** Only a platform administrator may call this. Tenant permissions do not apply. */
export const PlatformAdminOnly = () => SetMetadata(PLATFORM_ADMIN_ONLY, true);

/** The tenant's plan must include this feature. */
export const RequireFeature = (feature: FeatureKey) => SetMetadata(REQUIRED_FEATURE, feature);

/**
 * Lets a tenant whose subscription has ended still make this change. Without
 * it, every state-changing tenant route is refused once the subscription is
 * cancelled or expired. Used for billing (so they can renew) and little else.
 */
export const AllowInactiveSubscription = () => SetMetadata(ALLOW_INACTIVE_SUBSCRIPTION, true);

/** Marks a route as reachable without signing in. Everything else requires a session. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/**
 * The caller must hold every listed permission in the tenant of their session.
 * Authorisation is by permission, never by role name.
 */
export const RequirePermissions = (...permissions: PermissionKey[]) =>
  SetMetadata(REQUIRED_PERMISSIONS, permissions);

export interface RateLimitRule {
  /** Distinguishes this limit's counters from every other limit's. */
  name: string;
  limit: number;
  windowSeconds: number;
  /**
   * What a counter is kept per. `ip+email` also reads `email` from the JSON
   * body, so one address cannot be attacked from many accounts or vice versa.
   */
  by: 'ip' | 'ip+email' | 'user';
}

export const RateLimit = (...rules: RateLimitRule[]) => SetMetadata(RATE_LIMITS, rules);

/** Injects the authenticated principal into a controller method. */
export const CurrentPrincipal = createParamDecorator((): Principal => {
  const principal = currentRequestContext()?.principal;
  if (!principal) throw new AppException(401, 'UNAUTHENTICATED', 'Sign in to continue.');
  return principal;
});
