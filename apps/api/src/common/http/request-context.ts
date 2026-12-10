import { AsyncLocalStorage } from 'node:async_hooks';
import type { FeatureKey, PermissionKey, SubscriptionStatus } from '@rentflow/types';

/**
 * Who is making the request. Built by the authentication guard from the
 * session row in the database — never from anything the client sends.
 */
export interface Principal {
  userId: string;
  sessionId: string;
  email: string;
  emailVerified: boolean;
  isPlatformAdmin: boolean;
  /**
   * The tenant this session acts in. Null when the user has no usable tenant
   * (platform administrator, suspended membership, or inactive tenant).
   */
  tenantId: string | null;
  membershipId: string | null;
  permissions: ReadonlySet<PermissionKey>;
  /** Subscription state of the session's tenant. Null when there is no tenant. */
  subscriptionStatus: SubscriptionStatus | null;
  /** Features the tenant's plan unlocks. */
  features: ReadonlySet<FeatureKey>;
  /** Branches this member is restricted to. Null means every branch. */
  branchIds: readonly string[] | null;
}

/** Per-request state carried through the async call chain. */
export interface RequestContext {
  requestId: string;
  ip?: string;
  userAgent?: string;
  principal?: Principal;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithRequestContext<T>(context: RequestContext, callback: () => T): T {
  return storage.run(context, callback);
}

export function currentRequestContext(): RequestContext | undefined {
  return storage.getStore();
}

/** Attaches the authenticated principal to the current request. */
export function setPrincipal(principal: Principal): void {
  const context = storage.getStore();
  if (context) context.principal = principal;
}
