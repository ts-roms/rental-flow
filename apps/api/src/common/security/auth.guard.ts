import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  AuthErrorCodes,
  ErrorCodes,
  SaasErrorCodes,
  USABLE_SUBSCRIPTION_STATUSES,
  type DeploymentMode,
  type FeatureKey,
  type PermissionKey,
} from '@rentflow/types';
import type { Request } from 'express';
import { ENV, type ApiEnv } from '../config/config.module.js';
import { AppException } from '../http/app.exception.js';
import { setPrincipal } from '../http/request-context.js';
import { ACCESS_COOKIE, readCookie } from './cookies.js';
import {
  ALLOW_INACTIVE_SUBSCRIPTION,
  DEPLOYMENT_ONLY,
  IS_PUBLIC,
  PLATFORM_ADMIN_ONLY,
  REQUIRED_FEATURE,
  REQUIRED_PERMISSIONS,
} from './decorators.js';
import { PrincipalService } from './principal.service.js';
import { TokenService } from './token.service.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const CSRF_HEADER = 'x-csrf-token';

const unauthenticated = () =>
  new AppException(401, ErrorCodes.UNAUTHENTICATED, 'Sign in to continue.');

/**
 * Global guard. A route is protected unless it is marked @Public().
 *
 *   0. Deployment: a route that belongs to the hosted service only, or to
 *      on-premises installations only, does not exist in the other mode.
 *   1. Authenticate: valid access token → live session in the database.
 *   2. CSRF: state-changing requests must carry the session's CSRF token.
 *   3. Authorise: the principal must hold every permission the route requires,
 *      or be a platform administrator where the route says so.
 *   4. Entitlement: the tenant's subscription must be usable for changes, and
 *      its plan must include any feature the route requires. On-premises both
 *      come from the installation's licence (see entitlements.ts); the checks
 *      here are the same.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly principals: PrincipalService,
    @Inject(ENV) private readonly env: ApiEnv,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const only = this.reflector.getAllAndOverride<DeploymentMode | undefined>(
      DEPLOYMENT_ONLY,
      targets,
    );
    if (only !== undefined && only !== this.env.DEPLOYMENT_MODE) {
      throw only === 'cloud'
        ? new AppException(
            404,
            SaasErrorCodes.NOT_AVAILABLE_ON_PREMISES,
            'This is not available on a self-hosted installation.',
          )
        : new AppException(404, SaasErrorCodes.ON_PREMISES_ONLY, 'Not found.');
    }
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<Request>();

    const token = readCookie(request, ACCESS_COOKIE);
    const claims = token ? await this.tokens.verifyAccessToken(token) : undefined;
    if (!claims) throw unauthenticated();

    const resolved = await this.principals.resolve(claims.sessionId);
    if (!resolved || resolved.principal.userId !== claims.userId) throw unauthenticated();
    const { principal } = resolved;

    if (!SAFE_METHODS.has(request.method)) {
      const presented = request.headers[CSRF_HEADER];
      const value = Array.isArray(presented) ? presented[0] : presented;
      if (!this.tokens.isValidCsrfToken(principal.sessionId, value)) {
        throw new AppException(
          403,
          AuthErrorCodes.CSRF_FAILED,
          'The request could not be verified. Reload the page and try again.',
        );
      }
    }

    if (this.reflector.getAllAndOverride<boolean>(PLATFORM_ADMIN_ONLY, targets)) {
      if (!principal.isPlatformAdmin) {
        throw new AppException(
          403,
          SaasErrorCodes.PLATFORM_ADMIN_REQUIRED,
          'Only a platform administrator can do this.',
        );
      }
      setPrincipal(principal);
      return true;
    }

    const declared = this.reflector.getAllAndOverride<PermissionKey[] | undefined>(
      REQUIRED_PERMISSIONS,
      targets,
    );
    const required = declared ?? [];
    const feature = this.reflector.getAllAndOverride<FeatureKey | undefined>(
      REQUIRED_FEATURE,
      targets,
    );
    // A route that declares permissions, even an empty list (the service then
    // decides by record), or a plan feature, works inside a business: the
    // tenant, subscription and plan checks all apply to it.
    if (declared !== undefined || feature !== undefined) {
      if (!principal.tenantId) {
        throw new AppException(
          403,
          AuthErrorCodes.NO_TENANT_CONTEXT,
          'No business is selected for this session.',
        );
      }
      if (!required.every((permission) => principal.permissions.has(permission))) {
        throw new AppException(
          403,
          AuthErrorCodes.PERMISSION_DENIED,
          'You do not have permission to do this.',
        );
      }

      const mutating = !SAFE_METHODS.has(request.method);
      const usable =
        principal.subscriptionStatus !== null &&
        USABLE_SUBSCRIPTION_STATUSES.includes(principal.subscriptionStatus);
      if (
        mutating &&
        !usable &&
        !this.reflector.getAllAndOverride<boolean>(ALLOW_INACTIVE_SUBSCRIPTION, targets)
      ) {
        throw new AppException(
          402,
          SaasErrorCodes.SUBSCRIPTION_INACTIVE,
          this.env.DEPLOYMENT_MODE === 'onprem'
            ? 'This installation has no current licence, so it is read-only. Ask your administrator to install a licence.'
            : 'The subscription for this business has ended. Renew it to make changes.',
        );
      }

      if (feature && !principal.features.has(feature)) {
        throw new AppException(
          403,
          SaasErrorCodes.FEATURE_NOT_IN_PLAN,
          this.env.DEPLOYMENT_MODE === 'onprem'
            ? 'This feature is not included in your licence.'
            : 'This feature is not included in your plan.',
        );
      }
    }

    setPrincipal(principal);
    return true;
  }
}
