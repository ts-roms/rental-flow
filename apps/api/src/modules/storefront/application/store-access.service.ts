import { Injectable } from '@nestjs/common';
import { entitledFeatures, entitledStatus } from '@rentflow/database';
import {
  StorefrontErrorCodes,
  USABLE_SUBSCRIPTION_STATUSES,
  type FeatureKey,
  type SubscriptionStatus,
} from '@rentflow/types';
import { PlatformPrismaService } from '../../../common/database/platform-prisma.service.js';
import { TenantDb } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import {
  currentRequestContext,
  runWithRequestContext,
  type Principal,
} from '../../../common/http/request-context.js';

/** A business whose public site is being visited. */
export interface Store {
  id: string;
  slug: string;
  name: string;
  currency: string;
  timezone: string;
  subscriptionStatus: SubscriptionStatus | null;
  features: FeatureKey[];
  /** The business takes bookings online and its subscription lets it. */
  canBook: boolean;
  onlineHoldMinutes: number;
}

/** The customer record of the signed-in person at one business. */
export interface StoreCustomer {
  id: string;
  status: 'ACTIVE' | 'BLOCKED' | 'ARCHIVED';
  groupTag: string | null;
}

/** Stands in for "nobody" where a visitor has not signed in. Never written anywhere. */
const NOBODY = '00000000-0000-0000-0000-000000000000';

export const storeNotFound = () =>
  new AppException(404, StorefrontErrorCodes.STORE_NOT_FOUND, 'There is no booking site here.');

/**
 * Where a public address becomes a tenant.
 *
 * Staff requests get their tenant from the session. A visitor has no session
 * with the business, so the tenant comes from the address instead, and only
 * for businesses that are active and have switched their site on. Everything
 * after that runs through the same tenant-scoped database access as staff
 * requests, as an actor with no permissions and no branch restriction.
 */
@Injectable()
export class StoreAccess {
  constructor(
    private readonly platform: PlatformPrismaService,
    private readonly tenantDb: TenantDb,
  ) {}

  /** Throws 404 for an unknown address, an inactive business, or a site that is switched off. */
  async resolve(slug: string): Promise<Store> {
    const tenant = await this.platform.client.tenant.findUnique({
      where: { slug },
      select: {
        id: true,
        slug: true,
        name: true,
        currency: true,
        timezone: true,
        status: true,
        businessSettings: {
          select: {
            storefrontEnabled: true,
            onlineBookingEnabled: true,
            onlineHoldMinutes: true,
          },
        },
        subscription: { select: { status: true, plan: { select: { features: true } } } },
      },
    });
    if (!tenant || tenant.status !== 'ACTIVE' || !tenant.businessSettings?.storefrontEnabled) {
      throw storeNotFound();
    }
    // The plan decides, or on-premises the licence: see entitlements.ts.
    const status = tenant.subscription ? entitledStatus(tenant.subscription.status) : null;
    const usable = status !== null && USABLE_SUBSCRIPTION_STATUSES.includes(status);
    const features = tenant.subscription ? entitledFeatures(tenant.subscription.plan) : [];
    // The site is a plan feature. Without it the address answers as if nothing
    // were there, exactly as when the business switches the site off.
    if (!features.includes('public_site')) throw storeNotFound();
    return {
      id: tenant.id,
      slug: tenant.slug,
      name: tenant.name,
      currency: tenant.currency,
      timezone: tenant.timezone,
      subscriptionStatus: status,
      features,
      // Booking online needs all three: a usable subscription, a plan that
      // includes it, and the business having it switched on.
      canBook:
        usable &&
        features.includes('online_booking') &&
        tenant.businessSettings.onlineBookingEnabled,
      onlineHoldMinutes: tenant.businessSettings.onlineHoldMinutes,
    };
  }

  /**
   * The business a verified custom domain points at. Null when the domain is
   * unknown or not verified; the caller then has nothing to show.
   */
  async slugForHost(host: string): Promise<string | null> {
    const row = await this.platform.client.tenantDomain.findUnique({
      where: { domain: host },
      select: {
        verifiedAt: true,
        tenant: {
          select: {
            slug: true,
            status: true,
            businessSettings: { select: { storefrontEnabled: true } },
            subscription: { select: { plan: { select: { features: true } } } },
          },
        },
      },
    });
    if (!row?.verifiedAt || row.tenant.status !== 'ACTIVE') return null;
    if (!row.tenant.businessSettings?.storefrontEnabled) return null;
    // A plan change takes the domain away without deleting the record.
    const features = row.tenant.subscription ? entitledFeatures(row.tenant.subscription.plan) : [];
    if (!features.includes('public_site')) return null;
    return features.includes('custom_domain') ? row.tenant.slug : null;
  }

  /**
   * Runs `work` as a visitor or customer of the store. The actor holds no
   * permissions: anything a service guards with one stays out of reach.
   */
  run<T>(store: Store, userId: string | null, work: (actor: Principal) => Promise<T>): Promise<T> {
    const outer = currentRequestContext();
    const signedIn = outer?.principal;
    const actor: Principal = {
      userId: userId ?? NOBODY,
      sessionId: signedIn?.sessionId ?? '',
      email: userId ? (signedIn?.email ?? '') : '',
      emailVerified: userId ? (signedIn?.emailVerified ?? false) : false,
      isPlatformAdmin: false,
      tenantId: store.id,
      membershipId: null,
      permissions: new Set(),
      subscriptionStatus: store.subscriptionStatus,
      features: new Set(store.features),
      branchIds: null,
    };
    return runWithRequestContext(
      {
        requestId: outer?.requestId ?? '',
        ip: outer?.ip,
        userAgent: outer?.userAgent,
        principal: actor,
      },
      () => work(actor),
    );
  }

  /** The signed-in person's customer record at this business, if they have one. */
  customerOf(store: Store, userId: string): Promise<StoreCustomer | null> {
    return this.tenantDb.runAs(store.id, (tx, tenantId) =>
      tx.customer.findFirst({
        where: { tenantId, userId },
        select: { id: true, status: true, groupTag: true },
      }),
    );
  }

  /** As `customerOf`, for requests that cannot go on without one. */
  async requireCustomer(store: Store, userId: string): Promise<StoreCustomer> {
    const customer = await this.customerOf(store, userId);
    if (!customer || customer.status === 'ARCHIVED') {
      throw new AppException(
        403,
        StorefrontErrorCodes.CUSTOMER_PROFILE_REQUIRED,
        'Finish setting up your details with this business first.',
      );
    }
    return customer;
  }
}
