import { Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule } from './common/config/config.module.js';
import { DatabaseModule } from './common/database/database.module.js';
import { AllExceptionsFilter } from './common/http/all-exceptions.filter.js';
import { ResponseEnvelopeInterceptor } from './common/http/response-envelope.interceptor.js';
import { LoggingModule } from './common/logging/logging.module.js';
import { StorageModule } from './common/storage/storage.module.js';
import { RedisModule } from './common/redis/redis.module.js';
import { SecurityModule } from './common/security/security.module.js';
import { AccessModule } from './modules/access/access.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { BillingModule } from './modules/billing/billing.module.js';
import { EntitlementsModule } from './modules/entitlements/entitlements.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { LicenceModule } from './modules/licence/licence.module.js';
import { MailModule } from './modules/mail/mail.module.js';
import { CatalogModule } from './modules/catalog/catalog.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { BookingsModule } from './modules/bookings/bookings.module.js';
import { CustomersModule } from './modules/customers/customers.module.js';
import { DocumentsModule } from './modules/documents/documents.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { MaintenanceModule } from './modules/maintenance/maintenance.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { AiModule } from './modules/ai/ai.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { StorefrontModule } from './modules/storefront/storefront.module.js';
import { RentalsModule } from './modules/rentals/rentals.module.js';
import { PricingModule } from './modules/pricing/pricing.module.js';
import { OrganizationModule } from './modules/organization/organization.module.js';
import { PlatformModule } from './modules/platform/platform.module.js';

@Module({
  imports: [
    ConfigModule,
    LoggingModule,
    DatabaseModule,
    RedisModule,
    StorageModule,
    SecurityModule,
    LicenceModule,
    MailModule,
    AuditModule,
    HealthModule,
    AuthModule,
    AccessModule,
    EntitlementsModule,
    OrganizationModule,
    CatalogModule,
    InventoryModule,
    PricingModule,
    CustomersModule,
    BookingsModule,
    DocumentsModule,
    RentalsModule,
    PaymentsModule,
    StorefrontModule,
    NotificationsModule,
    MaintenanceModule,
    ReportsModule,
    AiModule,
    BillingModule,
    PlatformModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
  ],
})
export class AppModule {}
