# Module architecture

The backend modules that exist under `apps/api/src/modules`, what each is responsible for, what it exports and imports, and the layering rules. Taken from the directory listing and each `*.module.ts` on 2026-12-10.

The specification lists thirty modules. Twenty-two were built, because several specified modules share one domain and one set of tables. The mapping is in [Where the specified modules live](#where-the-specified-modules-live).

Related: [system architecture](system-architecture.md), [API reference](../api/api-reference.md), and one document per area under [modules](../modules/).

## Layering

```
<name>.module.ts
http/            controllers: parse, authorise by decorator, delegate, map
application/     services: one use case per public method; owns the transaction
domain/          pure functions: calculators, state machines, templates (no database, no HTTP)
infrastructure/  repositories, where a module has them
providers/       external adapters (payments only)
```

The rule is **controllers → application services → domain functions → `TenantDb`**.

- **Controllers** contain no business logic and no persistence. They declare access with `@RequirePermissions`, `@RequireFeature`, `@PlatformAdminOnly`, `@Public` and `@RateLimit`, validate with `ZodValidationPipe`, and call one service method.
- **Application services** open the transaction with `TenantDb.run((tx, tenantId) => …)` and do the work inside it. They also apply the checks a decorator cannot express: branch restriction, the grant rule, plan limits, ownership of a record by a customer.
- **Domain functions** are pure and are tested without a database: the pricing engine and rental rules (`pricing/domain`), availability maths and the booking state machine (`bookings/domain`), ledger posting rules and the receipt PDF (`payments/domain`), agreement templates and PDF (`rentals/domain`), public-site rules (`storefront/domain`), and the assistant's intent detector, rule engine, response generator and confidence scorer (`ai/domain`).
- **Persistence** is Prisma through the transaction client that `TenantDb` hands out. Only `auth` and `access` have repository classes; the other modules query through `tx` inside their application services. There is no repository layer in general.

Not every module has every folder. `entitlements` and `mail` are a single service file each.

### What enforces it

`eslint.config.mjs` has three boundary rules (`no-restricted-imports`):

| Applies to                                                        | Forbidden imports                                                     | Effect                                                       |
| ----------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------ |
| `apps/api/src/**/http/**/*.ts`, `apps/api/src/**/*.controller.ts` | `@rentflow/database`, `**/infrastructure/**`, `**/common/database/**` | A controller cannot reach Prisma, a repository or `TenantDb` |
| `packages/**`                                                     | `@rentflow/api`, `@rentflow/web`, `@rentflow/worker`, `**/apps/**`    | Packages never depend on apps                                |
| `apps/web/**`                                                     | `@rentflow/database`                                                  | The web app reaches data only through the API                |

That is the whole of the automated enforcement. Nothing in lint stops one module from importing another module's files, stops a business module from injecting `PlatformPrismaService`, or checks that `domain/` stays free of database imports. Those are conventions.

### How modules actually depend on each other

`ARCHITECTURE.md` says a module talks to another only through that module's exported application service. The code is looser than that, in three ways worth knowing before changing anything:

1. **Shared helper files are imported directly across modules**, without a Nest import. The most used are `catalog/application/catalog.support.ts` (not-found and conflict helpers, branch scope), `inventory/application/inventory.support.ts`, `bookings/application/bookings.support.ts`, `bookings/application/allocation.ts` (the allocation and locking code, used by inventory, rentals, maintenance and the public site), `pricing/application/pricing.support.ts`, `pricing/domain/rental-rules.ts` and `pricing/domain/zoned-time.ts`, and `payments/application/finance.support.ts`.
2. **Services read other modules' tables directly** through the shared transaction. A hand-over reads bookings, allocations, assets and payments in one transaction; reports read almost every table. This is what makes cross-module operations atomic, and it means table ownership is by convention.
3. **`auth/infrastructure/identity.repository.ts` is imported by `access`, `maintenance`, `platform` and `storefront`** to look up users by id or email. It uses the platform connection.

Nest module imports are therefore few, and none of them is circular. The intended direction is foundation → catalogue and inventory → pricing → bookings → rentals → payments → public site, reports and the assistant. At file level it is not strictly one-way: `rentals` imports `payments/application/finance.support.ts` and `payments` imports `rentals/domain/contract-pdf.ts`, and `inventory` imports `bookings/application/allocation.ts` to refuse changes that bookings depend on.

## Shared kernel

`apps/api/src/common`, all global modules, imported once by `AppModule`:

| Module           | Provides                                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------------------- |
| `ConfigModule`   | `ENV`: the validated environment (`@rentflow/config/env`)                                                   |
| `LoggingModule`  | `AppLogger` (pino)                                                                                          |
| `DatabaseModule` | `PrismaService` (`rentflow_app`), `PlatformPrismaService` (`rentflow_platform`), `TenantDb`                 |
| `RedisModule`    | `RedisService` (rate limits, readiness)                                                                     |
| `StorageModule`  | `StorageService` (signed links, object checks)                                                              |
| `SecurityModule` | `PasswordService`, `TokenService`, `PrincipalService`; registers `AuthGuard` then `RateLimitGuard` globally |

`common/http` holds the request context, the exception filter, the response envelope, the Zod validation pipe and the OpenAPI helpers. `AppModule` registers the filter and the interceptor globally.

## Modules

“Global” means the module is marked `@Global()`, so its exports are injectable everywhere without an import.

| Module          | Responsibility                                                                                                                                                                                                 | Controllers (route prefixes)                                                                                          | Nest imports                                                      | Exports                                                        |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------- |
| `health`        | Liveness and readiness (PostgreSQL, Redis)                                                                                                                                                                     | `/health`                                                                                                             | —                                                                 | —                                                              |
| `auth`          | Registration, sign-in, sessions and refresh rotation, email verification, password reset and change, accepting invitations, switching business                                                                 | `/auth`                                                                                                               | —                                                                 | `AccountService`, `SessionService`                             |
| `access`        | Members, invitations, roles and the permission catalogue; the grant rule and the last-owner rule; branch restriction of members                                                                                | `/members`, `/invitations`, `/roles`, `/permissions`                                                                  | —                                                                 | —                                                              |
| `audit`         | Writing audit entries and security events; the business's audit log                                                                                                                                            | `/audit-logs`                                                                                                         | —                                                                 | `AuditService` (global)                                        |
| `mail`          | Putting account emails on the `mail` queue                                                                                                                                                                     | —                                                                                                                     | —                                                                 | `MailService` (global)                                         |
| `entitlements`  | Plan limits: users, branches, bookings per month, storage. Each check takes a lock held to the end of the caller's transaction                                                                                 | —                                                                                                                     | —                                                                 | `EntitlementsService` (global)                                 |
| `organization`  | Business profile and settings, holidays, branches                                                                                                                                                              | `/business`, `/branches`                                                                                              | —                                                                 | —                                                              |
| `billing`       | The business's own view of its subscription: plan, usage, invoices, change plan, cancel, resume. Writes go through the platform connection and the billing rules in `packages/database/src/saas`               | `/billing`                                                                                                            | —                                                                 | —                                                              |
| `platform`      | Platform administration: dashboard, tenants (approve, suspend, reactivate, archive, subscription override), plans, invoices and payments, platform settings, cross-tenant audit log, running the billing cycle | `/platform`                                                                                                           | —                                                                 | —                                                              |
| `catalog`       | Categories with templates and attributes; products, variants, links (bundles, accessories, add-ons); product CSV import and export                                                                             | `/categories`, `/products`                                                                                            | —                                                                 | —                                                              |
| `inventory`     | Serialized assets, counted stock and movements, bookable resources and weekly schedules; asset CSV import and export                                                                                           | `/assets`, `/inventory`, `/resources`                                                                                 | —                                                                 | —                                                              |
| `pricing`       | Rates, pricing rules, add-ons, discount codes, rental rule sets, blackout dates, quotes; the pricing engine                                                                                                    | `/products/:id/rates`, `/pricing-rules`, `/add-ons`, `/discount-codes`, `/rental-rules`, `/blackout-dates`, `/quotes` | —                                                                 | `QuoteService`                                                 |
| `customers`     | Customer records as staff see them                                                                                                                                                                             | `/customers`                                                                                                          | —                                                                 | —                                                              |
| `bookings`      | Bookings, allocation and double-booking prevention, holds, status changes, rescheduling, series, notes; availability, slots, timeline, blocked time                                                            | `/bookings`, `/availability`                                                                                          | `PricingModule`                                                   | `BookingsService`, `AvailabilityService`                       |
| `documents`     | Private files: upload tickets, confirmation, download links and their history; customer documents; storing server-generated PDFs                                                                               | `/documents`, `/customers/:customerId/documents`                                                                      | —                                                                 | `DocumentsService`                                             |
| `rentals`       | Hand-over, extensions, charges, return with inspections and damage reports; agreement wording, PDF generation and acknowledgment                                                                               | `/rentals`, `/bookings/:id/check-out`, `/bookings/:id/contracts`, `/contracts`, `/contract-templates`                 | `PricingModule`, `DocumentsModule`                                | —                                                              |
| `payments`      | Payments and allocation, deposits (collect, deduct, refund), refunds, the double-entry ledger, receipts, idempotency keys, gateway adapters and notifications, finance summaries                               | `/payments`, `/refunds`, `/bookings/:id/finance`, `/bookings/:id/deposit`, `/finance`, `/webhooks/payments`           | `DocumentsModule`                                                 | `PaymentsService`, `PaymentProviders`, `FinanceReportsService` |
| `storefront`    | The public site, customer accounts and the customer portal, customer requests and the staff inbox for them, site settings, pictures and custom domains                                                         | `/storefront`, `/customer-requests`, `/store-domains`, `/store/:slug`, `/portal/:slug`                                | `AuthModule`, `BookingsModule`, `PricingModule`, `PaymentsModule` | —                                                              |
| `notifications` | Raising notification events inside the caller's transaction (`Notifier`); a person's in-app inbox and preferences; business switches, wording and delivery history                                             | `/notifications`                                                                                                      | —                                                                 | `Notifier`, `InboxService` (global)                            |
| `maintenance`   | Maintenance requests, work orders, costs, photographs and preventive schedules; taking units out of booking with `BLOCK` allocations                                                                           | `/maintenance`                                                                                                        | —                                                                 | —                                                              |
| `reports`       | Dashboard figures, seven reports and CSV export, all computed from live rows                                                                                                                                   | `/reports`                                                                                                            | `PaymentsModule`                                                  | `ReportsService`                                               |
| `ai`            | The assistant: questions answered by fixed rules from the caller's own records, conversations, feedback, suggestions                                                                                           | `/ai`                                                                                                                 | `ReportsModule`, `PaymentsModule`, `BookingsModule`               | —                                                              |

There is also `apps/api/src/cli`, which holds the command-line entry points (creating a platform administrator); it is not a Nest feature module.

### Which modules use the platform connection

`PlatformPrismaService` bypasses row-level security. These are all the places that inject it (found with a search of `apps/api/src`):

| Where                                                                            | Why                                                                                   |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `common/security/principal.service.ts`                                           | Resolve a session to a user, business, roles and permissions                          |
| `auth/infrastructure/identity.repository.ts`, `session.repository.ts`            | Users, sessions, tokens, registration, login history                                  |
| `audit/application/audit.service.ts`                                             | Security events (platform table)                                                      |
| `billing/application/billing.service.ts`                                         | Billing tables are read-only to the tenant role; changes go through the billing rules |
| `platform/application/*`                                                         | Platform administration                                                               |
| `payments/application/payment-webhooks.service.ts`                               | A gateway notification arrives before its business is known                           |
| `storefront/application/store-access.service.ts`, `customer-accounts.service.ts` | Resolve a slug or custom domain to a business; create and link customer sign-ins      |

Everything else reaches data through `TenantDb`. `TenantDb.runAs(tenantId, …)` (an explicit tenant instead of the session's) is used by the public site and portal with the id returned by `StoreAccess.resolve`, by the gateway settlement with the id of the payment's own row, and by the portal inbox.

## Where the specified modules live

| Specified module                                  | Built as                                                                                                                                      |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| AuthModule                                        | `auth`                                                                                                                                        |
| UsersModule                                       | No module. Users are handled by `auth` (own account) and `access` (members of a business)                                                     |
| TenantsModule                                     | No module. Registration creates the tenant in `auth`; the business edits itself in `organization`; the platform manages tenants in `platform` |
| BranchesModule                                    | `organization`                                                                                                                                |
| RolesModule, PermissionsModule                    | `access`. The permission catalogue is code (`packages/types/src/access.ts`), synchronised by `pnpm db:seed`                                   |
| SubscriptionsModule, BillingModule                | `billing` (tenant side), `platform` (platform side), rules in `packages/database/src/saas`, limits in `entitlements`                          |
| CustomersModule                                   | `customers` (staff), `storefront` (the customer's own account), `documents` (customer documents)                                              |
| CategoriesModule, ProductsModule                  | `catalog`                                                                                                                                     |
| AssetsModule, InventoryModule, ResourcesModule    | `inventory`                                                                                                                                   |
| PricingModule                                     | `pricing`                                                                                                                                     |
| AvailabilityModule, BookingsModule                | `bookings`                                                                                                                                    |
| RentalsModule, ContractsModule, InspectionsModule | `rentals`                                                                                                                                     |
| PaymentsModule, DepositsModule, RefundsModule     | `payments`                                                                                                                                    |
| MaintenanceModule                                 | `maintenance`                                                                                                                                 |
| NotificationsModule                               | `notifications` (API side), `mail`, and the worker for delivery                                                                               |
| ReportsModule                                     | `reports`; finance summaries are in `payments`                                                                                                |
| DocumentsModule                                   | `documents`; agreement templates are in `rentals`                                                                                             |
| AiModule                                          | `ai`                                                                                                                                          |
| AuditModule                                       | `audit`; the cross-tenant view is in `platform`                                                                                               |
| PlatformAdminModule                               | `platform`                                                                                                                                    |

Modules that exist and are not in the specification: `health`, `mail`, `entitlements`, `organization`, `access`, `catalog`, `storefront`.

## Shared packages

| Package                | Contents                                                                                                                                                                                                                                                                                               | Used by                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| `@rentflow/types`      | Framework-free types and constants: API envelope and error codes, permission catalogue and built-in role templates, plan features, queue and job names, the types of every area                                                                                                                        | api, worker, web, sdk, validation, database |
| `@rentflow/validation` | Zod schemas for every request, pagination and sort parsing, category attribute validation, the CSV reader and writer used by imports                                                                                                                                                                   | api, web, sdk                               |
| `@rentflow/config`     | Environment schemas and loader, the pino logger with redaction, Redis URL parsing, shared `tsconfig` presets                                                                                                                                                                                           | api, worker                                 |
| `@rentflow/database`   | Prisma schema, migrations, generated client, seed and permission sync, and logic shared by the API and the worker: billing rules and cycle (`saas`), hold expiry (`bookings`), notification events, dispatch and reminders (`notifications`), preventive schedules (`maintenance`), cleanup (`system`) | api, worker                                 |
| `@rentflow/sdk`        | Typed API client: envelope unwrapping, error mapping, CSRF header, one retry after refreshing an expired session                                                                                                                                                                                       | web                                         |
| `@rentflow/ui`         | Component library built on shadcn/ui conventions (buttons, forms, tables, dialogs, toasts and so on)                                                                                                                                                                                                   | web                                         |

`packages/database` is an addition to the specified package list: the worker needs the Prisma client and the shared rules, and apps must not import from each other.

## The worker

`apps/worker/src/main.ts` wires six queues to processors in `apps/worker/src/processors` (`system`, `mail`, `billing`, `bookings`, `notifications`, `maintenance`). The processors are thin: the logic they run is in `packages/database/src`. See [system architecture](system-architecture.md#what-is-synchronous-and-what-is-queued).

## What is not here yet

- **Lint rules for module-to-module imports and for the platform connection.** Only the three boundaries above are enforced.
- **A repository layer.** Planned in `ARCHITECTURE.md`; in practice services use the transaction client directly.
- **A domain event bus and outbox table.** Cross-module effects are direct calls (`AuditService.record`, `Notifier.raise`, `EntitlementsService.assert…`) inside the caller's transaction.
- **Separate modules for users, tenants, deposits, refunds, contracts, inspections, resources and availability.** Their responsibilities are covered as mapped above; nothing was left out by the merge, but the names in the specification do not exist as code.
- **Support tickets** have no module, table or route.
