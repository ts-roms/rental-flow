import { resolveTxt } from 'node:dns/promises';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { CustomerAccountsService } from './application/customer-accounts.service.js';
import { CustomerRequestsService } from './application/customer-requests.service.js';
import { PortalService } from './application/portal.service.js';
import { StoreAccess } from './application/store-access.service.js';
import { StoreAvailabilityService } from './application/store-availability.service.js';
import { StoreCatalogService } from './application/store-catalog.service.js';
import {
  StorefrontAdminService,
  TXT_RESOLVER,
  type TxtResolver,
} from './application/storefront-admin.service.js';
import {
  CustomerRequestsController,
  PortalController,
  StoreController,
  StoreDomainsController,
  StorefrontAdminController,
} from './http/storefront.controller.js';
import { PortalNotificationsController } from './http/portal-notifications.controller.js';

const systemDns: TxtResolver = { resolveTxt: (name) => resolveTxt(name) };

/**
 * The public booking site and the customer portal, with what a business sets
 * up for them. This module holds no booking, pricing or payment rules of its
 * own: it decides who is asking and what they may see, then uses the same
 * services as staff.
 */
@Module({
  imports: [AuthModule, BookingsModule, PricingModule, PaymentsModule],
  controllers: [
    StorefrontAdminController,
    CustomerRequestsController,
    StoreDomainsController,
    StoreController,
    PortalController,
    PortalNotificationsController,
  ],
  providers: [
    StoreAccess,
    StoreCatalogService,
    StoreAvailabilityService,
    CustomerAccountsService,
    PortalService,
    CustomerRequestsService,
    StorefrontAdminService,
    { provide: TXT_RESOLVER, useValue: systemDns },
  ],
  exports: [CustomerRequestsService],
})
export class StorefrontModule {}
