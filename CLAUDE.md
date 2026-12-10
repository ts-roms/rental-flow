# PROJECT: RENTFLOW
# Universal Rental Management SaaS Platform
# MASTER DEVELOPMENT SPECIFICATION

Act as a Principal Software Architect, Senior Full-Stack Engineer, Database Architect, UI/UX Designer, DevOps Engineer, QA Engineer, and Application Security Engineer.

Your responsibility is to architect, develop, test, audit, and prepare a production-ready Universal Rental Management SaaS platform called **RentFlow**.

This is not a simple CRUD application. Build a comprehensive, scalable, secure, modular, multi-tenant commercial rental management platform supporting multiple rental industries.

The application must support both online customer bookings and internal admin/staff-assisted rental operations.

Do not implement this as separate applications for each rental category. Build a configurable universal rental engine with specialized workflows and attributes.

---

# 1. PROJECT OBJECTIVES

Build a SaaS platform that allows multiple rental businesses to manage their complete operations.

Supported businesses include:

1. Dress and clothing rental.
2. Car and vehicle rental.
3. Motorcycle rental.
4. Basketball court rental.
5. Badminton court rental.
6. Tennis and sports facility rental.
7. Equipment and machinery rental.
8. Camera and photography equipment rental.
9. Event venue and function hall rental.
10. Furniture and appliance rental.
11. Party and event equipment rental.
12. Tools and construction equipment rental.
13. Custom rental categories.

The platform must allow administrators to create custom categories, attributes, pricing rules, rental durations, and workflows.

Primary objectives:

- Multi-tenant SaaS architecture.
- Complete rental lifecycle management.
- Universal inventory and asset management.
- Online and internal booking management.
- Real-time availability.
- Financial and payment management.
- Customer self-service.
- Multi-branch operations.
- Business analytics.
- AI-powered operational assistance.
- Secure tenant data isolation.
- Subscription and billing management.

Initial target market: Philippines, with architecture designed for international expansion.

Default currency: PHP.
Default timezone: Asia/Manila.

Both currency and timezone must be configurable per tenant.

---

# 2. TECHNOLOGY STACK

Use the following stack unless the existing repository contains a justified, working equivalent.

## Frontend

- Next.js App Router.
- React.
- TypeScript.
- TailwindCSS.
- shadcn/ui.
- Lucide icons.
- React Hook Form.
- Zod.
- TanStack Query.
- Reusable component architecture.

## Backend

- NestJS.
- TypeScript.
- REST API.
- Swagger/OpenAPI.
- Prisma ORM.
- Domain-oriented modular monolith.

## Infrastructure

- PostgreSQL.
- Redis.
- BullMQ.
- Docker.
- S3-compatible file storage.
- GitHub Actions.
- Structured logging.
- Error monitoring.

## Testing

- Jest or Vitest.
- Supertest.
- Playwright.
- API integration testing.
- Database integration testing.
- E2E testing.
- Security testing.
- Concurrency testing.

Use consistent dependency versions and avoid unnecessary libraries.

---

# 3. SYSTEM ARCHITECTURE

Build a modular monolith with clear domain boundaries.

Recommended monorepo:

rentflow/
  apps/
    web/
    api/
    worker/
  packages/
    ui/
    types/
    validation/
    config/
    sdk/
  infrastructure/
    docker/
    deployment/
    scripts/
  docs/
    architecture/
    database/
    api/
    security/
    deployment/

Backend modules:

- AuthModule
- UsersModule
- TenantsModule
- BranchesModule
- RolesModule
- PermissionsModule
- SubscriptionsModule
- BillingModule
- CustomersModule
- CategoriesModule
- ProductsModule
- AssetsModule
- InventoryModule
- ResourcesModule
- PricingModule
- AvailabilityModule
- BookingsModule
- RentalsModule
- ContractsModule
- InspectionsModule
- PaymentsModule
- DepositsModule
- RefundsModule
- MaintenanceModule
- NotificationsModule
- ReportsModule
- DocumentsModule
- AiModule
- AuditModule
- PlatformAdminModule

Follow separation of concerns.

Use controllers for HTTP handling, application services for use cases, domain services for business rules, and repositories for persistence.

Do not put business logic inside controllers.

Avoid circular dependencies and duplicate implementations.

---

# 4. MULTI-TENANT SAAS MANAGEMENT

Implement complete SaaS administration.

## Platform administration

- Platform dashboard.
- Tenant registration.
- Tenant approval.
- Tenant activation and suspension.
- Tenant archiving.
- Tenant details.
- Tenant usage monitoring.
- Subscription plans.
- Subscription management.
- Trial subscriptions.
- Monthly and annual billing.
- Invoice generation.
- Payment records.
- Subscription renewals.
- Failed payment handling.
- Subscription expiration.
- Plan upgrades and downgrades.
- Feature entitlements.
- User limits.
- Branch limits.
- Storage limits.
- Booking limits.
- Platform-wide configurations.
- Platform audit logs.
- Support ticket management.

## Tenant administration

- Business profile.
- Logo and branding.
- Business address.
- Contact details.
- Business hours.
- Holidays.
- Branch management.
- Employee management.
- Roles and permissions.
- Tenant-specific settings.
- Currency.
- Timezone.
- Tax settings.
- Booking policies.
- Rental policies.
- Cancellation policies.
- Notification preferences.
- Custom domain configuration.

## Subscription plans

Provide configurable plans:

- Starter.
- Basic.
- Professional.
- Enterprise.

Do not hardcode subscription entitlements in the frontend.

All subscription limits must be enforced by backend services.

---

# 5. AUTHENTICATION AND AUTHORIZATION

Implement:

- Registration.
- Login.
- Logout.
- Email verification.
- Forgot password.
- Password reset.
- Secure sessions.
- Refresh token rotation if JWT is used.
- Optional MFA.
- Login history.
- Account lockout.
- User invitations.
- Password policies.
- Session expiration.
- Device/session management.

Roles:

- SUPER_ADMIN.
- TENANT_OWNER.
- TENANT_ADMIN.
- BRANCH_MANAGER.
- RENTAL_MANAGER.
- INVENTORY_MANAGER.
- CASHIER.
- STAFF.
- ACCOUNTANT.
- CUSTOMER.

Implement granular permission-based authorization.

Support custom roles.

Support branch-level restrictions.

CRITICAL:
Never trust tenant IDs supplied by the client as authorization.

Resolve tenant context through trusted authenticated identity or validated public tenant routing.

Every tenant-owned query must enforce tenant isolation.

Use composite foreign keys where practical and PostgreSQL Row-Level Security as an additional defense where appropriate.

---

# 6. UNIVERSAL RENTAL CATEGORY ENGINE

Build a configurable category system.

Default categories:

- Dress and fashion.
- Cars and vehicles.
- Motorcycles.
- Sports courts.
- Sports facilities.
- Equipment.
- Machinery.
- Camera equipment.
- Venues.
- Furniture.
- Appliances.
- Event equipment.
- Construction tools.
- Custom categories.

Each category must support:

- Category name.
- Description.
- Images.
- Custom attributes.
- Required fields.
- Validation rules.
- Rental duration settings.
- Pricing configurations.
- Deposit policies.
- Booking policies.
- Inspection requirements.
- Document requirements.

Do not hardcode category-specific fields into the universal product model.

Use configurable category attributes and specialized domain extensions where needed.

Examples:

DRESS:
- Size.
- Color.
- Measurements.
- Designer.
- Cleaning requirements.
- Fitting appointment.

CAR:
- Plate number.
- Make.
- Model.
- Year.
- Mileage.
- Fuel level.
- Transmission.
- Insurance.
- Driver information.

COURT:
- Court number.
- Sport type.
- Capacity.
- Surface type.
- Available time slots.
- Peak and off-peak schedules.

EQUIPMENT:
- Serial number.
- Manufacturer.
- Accessories.
- Technical specifications.
- Maintenance schedule.

VENUE:
- Capacity.
- Amenities.
- Event type.
- Setup time.
- Teardown time.
- Event packages.

---

# 7. INVENTORY AND ASSET MANAGEMENT

Support three inventory models:

1. Serialized physical assets.
2. Quantity-based inventory.
3. Bookable resources.

Implement:

- Product management.
- Asset management.
- Categories.
- Subcategories.
- Product variants.
- SKU.
- Barcode.
- QR code.
- Serial numbers.
- Product images.
- Product descriptions.
- Replacement value.
- Asset condition.
- Operational status.
- Branch assignment.
- Inventory adjustments.
- Stock movements.
- Asset transfers.
- Inventory history.
- Maintenance history.
- Asset retirement.
- Bulk import.
- Bulk export.
- Inventory search.
- Advanced filters.

Asset states:

- AVAILABLE.
- RESERVED.
- RENTED.
- MAINTENANCE.
- DAMAGED.
- LOST.
- RETIRED.

Keep physical condition, operational status, and booking allocation separate.

Support product bundles, accessories, and add-ons.

---

# 8. RENTAL CONFIGURATION ENGINE

Implement configurable rental rules.

Supported rental durations:

- Half-hourly.
- Hourly.
- Daily.
- Weekly.
- Monthly.
- Custom duration.

Configurations:

- Minimum duration.
- Maximum duration.
- Advance booking period.
- Preparation time.
- Cleaning buffer.
- Return buffer.
- Business hours.
- Holidays.
- Blackout dates.
- Cancellation policies.
- Extension policies.
- Deposit requirements.
- Required documents.
- Inspection requirements.
- Late fee policies.

Pricing models:

- Fixed price.
- Hourly.
- Daily.
- Weekly.
- Monthly.
- Tiered pricing.
- Peak pricing.
- Off-peak pricing.
- Weekend pricing.
- Holiday pricing.
- Seasonal pricing.
- Customer-specific pricing.
- Branch-specific pricing.
- Long-term discounts.

Implement a deterministic pricing engine.

Every calculation must return:

- Base rate.
- Duration.
- Subtotal.
- Discounts.
- Add-ons.
- Service fees.
- Taxes.
- Deposit.
- Total payable.

Use precise monetary arithmetic.

Store immutable pricing snapshots for confirmed bookings.

---

# 9. BOOKING AND RESERVATION ENGINE

Support:

- Online customer bookings.
- Staff bookings.
- Admin bookings.
- Walk-in reservations.
- API bookings.
- Recurring reservations.
- Multi-item bookings.
- Multi-resource bookings.
- Booking approval.
- Booking confirmation.
- Booking cancellation.
- Booking rescheduling.
- Booking extension.
- Waitlists.
- Booking holds.
- Booking expiration.
- Booking history.
- Booking notes.
- Booking attachments.
- Booking status history.

Booking statuses:

- DRAFT.
- PENDING.
- CONFIRMED.
- CHECKED_OUT.
- COMPLETED.
- CANCELLED.
- REJECTED.
- EXPIRED.
- NO_SHOW.

Implement:

- Availability search.
- Calendar view.
- Timeline view.
- Resource scheduling.
- Conflict detection.
- Booking validation.
- Capacity management.
- Reservation holds.
- Booking notifications.

CRITICAL DOUBLE-BOOKING REQUIREMENTS:

Availability must be enforced on the backend and database.

For serialized assets:
Prevent overlapping active allocations.

For courts:
Prevent overlapping reservations for the same court.

For quantity-based inventory:
Prevent allocations exceeding available capacity during overlapping rental periods.

Use PostgreSQL transactions, appropriate exclusion constraints, row locking, and atomic allocation logic.

Do not rely on frontend calendar validation.

Handle simultaneous booking attempts safely.

Support timezone-aware date and time calculations.

---

# 10. RENTAL TRANSACTION MANAGEMENT

Implement the complete rental lifecycle.

## Check-out

- Retrieve confirmed booking.
- Verify customer.
- Verify required documents.
- Verify payment.
- Verify deposit.
- Allocate assets.
- Inspect asset condition.
- Record mileage/fuel where applicable.
- Record accessories.
- Upload inspection photographs.
- Generate rental agreement.
- Obtain customer acknowledgment.
- Record check-out time.
- Update asset status.

## Active rental

- View active rental.
- Rental due date.
- Rental extension.
- Usage tracking.
- Additional charges.
- Customer requests.
- Overdue tracking.
- Rental history.

## Check-in

- Record actual return.
- Inspect returned asset.
- Record damage.
- Record missing accessories.
- Calculate late fees.
- Calculate damage charges.
- Calculate deposit deductions.
- Upload photographs.
- Process additional payment.
- Process deposit refund.
- Complete rental transaction.
- Release or maintain asset.

---

# 11. CONTRACT AND DOCUMENT MANAGEMENT

Implement:

- Rental agreement templates.
- Tenant-branded agreements.
- Dynamic contract fields.
- Agreement versioning.
- PDF generation.
- Digital acknowledgment.
- E-signature provider integration.
- Contract attachments.
- Customer documents.
- Vehicle documentation.
- Identification documents.
- Document expiration reminders.
- Secure document storage.
- Download history.
- Audit history.

Use private storage and short-lived signed URLs for sensitive documents.

Do not claim that a basic signature image automatically constitutes legally compliant electronic signing.

---

# 12. PAYMENT AND FINANCIAL MANAGEMENT

Implement:

- Full payments.
- Partial payments.
- Cash payments.
- Bank transfer.
- Manual payment verification.
- Online payment gateways.
- Payment confirmation.
- Payment allocation.
- Payment receipts.
- Security deposits.
- Deposit deductions.
- Deposit refunds.
- Late fees.
- Damage charges.
- Discounts.
- Additional services.
- Refunds.
- Outstanding balances.
- Financial ledger.
- Payment history.

Payment gateway architecture must use provider adapters.

Prepare for authorized Philippine payment gateway integrations.

Financial safeguards:

- Never store raw card details or CVV.
- Verify webhook signatures.
- Use idempotency keys.
- Prevent duplicate payments.
- Use database transactions.
- Keep immutable financial transaction records.
- Separate refundable deposit liabilities from rental revenue.
- Maintain complete payment and refund audit history.

Reports:

- Daily collections.
- Rental revenue.
- Outstanding balances.
- Deposits held.
- Deposit refunds.
- Refund history.
- Penalty collections.
- Discounts.
- Payment method breakdown.

---

# 13. CUSTOMER MANAGEMENT

Implement:

- Customer registration.
- Customer profiles.
- Contact information.
- Addresses.
- Identification details.
- Customer documents.
- Rental history.
- Booking history.
- Payment history.
- Outstanding balances.
- Customer notes.
- Customer verification.
- Customer communication.
- Customer status.
- Customer segmentation.
- Customer activity history.

Ensure customers can only access their own records.

---

# 14. CUSTOMER PORTAL AND PUBLIC BOOKING WEBSITE

Every tenant must have a public booking website.

Example:
rentflow.com/business-name

Support custom domains.

Public website features:

- Business branding.
- Logo.
- Banner.
- Product catalog.
- Category pages.
- Product details.
- Search.
- Filters.
- Availability calendar.
- Pricing.
- Add-ons.
- Customer registration.
- Booking checkout.
- Payment.
- Terms and conditions.
- Contact information.
- SEO.
- Mobile-responsive layouts.

Customer portal:

- Dashboard.
- Profile.
- My bookings.
- Active rentals.
- Rental history.
- Payments.
- Deposits.
- Receipts.
- Contracts.
- Extension requests.
- Cancellation requests.
- Rescheduling.
- Support requests.
- Notifications.

---

# 15. MAINTENANCE AND DAMAGE MANAGEMENT

Implement:

- Maintenance requests.
- Work orders.
- Preventive maintenance.
- Maintenance schedules.
- Asset inspections.
- Damage reports.
- Before/after photographs.
- Repair expenses.
- Maintenance costs.
- Asset downtime.
- Replacement tracking.
- Asset retirement.
- Maintenance history.

Prevent damaged or unavailable assets from being allocated.

---

# 16. NOTIFICATION ENGINE

Support:

- Email.
- SMS.
- In-app notifications.

Notification events:

- New booking.
- Booking confirmation.
- Booking cancellation.
- Payment received.
- Payment failure.
- Upcoming rental.
- Rental due.
- Overdue rental.
- Return completed.
- Deposit refunded.
- Maintenance assignment.
- Subscription expiration.
- Failed subscription payment.

Implement:

- Notification templates.
- Tenant-specific templates.
- Background processing.
- Retry policies.
- Delivery tracking.
- Failure logging.
- Scheduled reminders.
- Notification preferences.

Use BullMQ for background tasks.

---

# 17. REPORTS AND ANALYTICS

## Dashboard

- Total bookings.
- Active rentals.
- Upcoming rentals.
- Overdue rentals.
- Total customers.
- Rental revenue.
- Pending payments.
- Deposits held.
- Inventory utilization.
- Branch performance.

## Operational reports

- Booking reports.
- Rental reports.
- Overdue reports.
- Inventory reports.
- Asset utilization.
- Maintenance reports.
- Cancellation reports.
- Customer activity.

## Financial reports

- Revenue.
- Payments.
- Refunds.
- Deposits.
- Outstanding balances.
- Discounts.
- Taxes.
- Penalties.
- Payment methods.
- Branch revenue.

## Business analytics

- Best-performing assets.
- Most rented products.
- Underutilized inventory.
- Customer retention.
- Average booking value.
- Peak periods.
- Booking conversion.
- Rental demand.

Implement filters by date range, branch, category, and rental type.

Ensure all reports are tenant-scoped.

---

# 18. AI ASSISTANT

Implement a modular AI Assistant.

IMPORTANT DEFAULT CONFIGURATION:

AI_ENABLED=true
AI_PROVIDER=heuristic
AI_FALLBACK_PROVIDER=heuristic
AI_CONFIDENCE_THRESHOLD=0.70
AI_MAX_RESPONSE_TOKENS=1000

The application must work without external AI API credentials when using heuristic mode.

## Architecture

Create:

- AiModule.
- AiService.
- AiProvider interface.
- AiProviderFactory.
- HeuristicProvider.
- IntentDetector.
- ContextRetrievalService.
- RuleEngine.
- ResponseGenerator.
- ConfidenceScorer.
- ConversationService.
- RecommendationService.
- FeedbackService.

## AI Features

1. Booking availability assistant.
2. Booking status assistant.
3. Inventory assistant.
4. Overdue rental assistant.
5. Revenue insights.
6. Pricing recommendations.
7. Demand analysis.
8. Asset utilization recommendations.
9. Maintenance insights.
10. Customer FAQ assistant.
11. Operational summaries.
12. Staff assistance.

## Heuristic Provider

Use:

- Pattern matching.
- Intent detection.
- Rule-based logic.
- Database context retrieval.
- Deterministic calculations.
- Response templates.
- Confidence scoring.
- Fallback responses.

Do not fabricate data.

Use real tenant-scoped records for business insights.

Do not allow AI to bypass authorization.

AI recommendations must be read-only by default.

Any action affecting bookings, payments, pricing, or inventory must require normal application authorization and explicit confirmation.

Design provider abstraction for future OpenAI, Anthropic, and local LLM integrations.

---

# 19. SAAS SUBSCRIPTION PRICING

Prepare configurable commercial plans:

STARTER: PHP 999/month.
BASIC: PHP 1,999/month.
PROFESSIONAL: PHP 3,999/month.
ENTERPRISE: Custom pricing.

These are initial proposed prices, not hardcoded billing rules.

Support:

- Monthly subscriptions.
- Annual subscriptions.
- Free trials.
- Plan upgrades.
- Plan downgrades.
- Subscription cancellation.
- Renewals.
- Invoices.
- Billing history.
- Entitlements.
- Usage limits.
- Additional branches.
- Additional users.
- Additional storage.

---

# 20. DATABASE ARCHITECTURE

Use PostgreSQL and Prisma.

Implement normalized database models for:

IDENTITY:
- users
- roles
- permissions
- user_roles
- role_permissions
- sessions

SAAS:
- tenants
- subscription_plans
- subscriptions
- invoices
- tenant_usage
- tenant_domains

ORGANIZATION:
- branches
- business_settings

CUSTOMERS:
- customers
- customer_addresses
- customer_documents

CATALOG:
- rental_categories
- category_attributes
- rental_products
- product_variants
- product_images

INVENTORY:
- assets
- inventory_balances
- inventory_movements
- asset_conditions

RESOURCES:
- bookable_resources
- resource_schedules
- resource_blocks

PRICING:
- pricing_rules
- rental_rates
- discounts
- taxes
- add_ons

BOOKING:
- bookings
- booking_items
- booking_allocations
- booking_status_history
- booking_holds

RENTALS:
- rental_contracts
- rental_transactions
- rental_items
- rental_extensions

INSPECTIONS:
- inspections
- inspection_items
- damage_reports

FINANCIAL:
- payments
- payment_allocations
- deposits
- deposit_movements
- refunds
- financial_ledger

MAINTENANCE:
- maintenance_requests
- maintenance_work_orders

NOTIFICATIONS:
- notifications
- notification_templates
- notification_logs

AI:
- ai_conversations
- ai_messages
- ai_feedback
- ai_recommendations

DOCUMENTS:
- documents
- document_templates

AUDIT:
- audit_logs
- security_events

Use UUIDs, appropriate indexes, composite foreign keys, constraints, timestamps, and tenant-aware relationships.

Add PostgreSQL exclusion constraints for serialized resource allocations where appropriate.

Use transactional locking for quantity-based allocations.

Store all timestamps in UTC and display according to tenant timezone.

Do not use floating-point types for financial values.

Do not store derived financial totals as the only source of truth.

---

# 21. FRONTEND APPLICATIONS AND UI/UX

Build three distinct application experiences:

1. SaaS Super Admin.
2. Tenant Admin and Staff.
3. Customer Portal and Public Website.

## SaaS Admin screens

- Dashboard.
- Tenants.
- Subscriptions.
- Plans.
- Billing.
- Usage.
- Support.
- Platform settings.
- Audit logs.

## Tenant screens

- Overview.
- Booking calendar.
- Bookings.
- Inventory.
- Products.
- Assets.
- Categories.
- Pricing.
- Customers.
- Rental transactions.
- Contracts.
- Payments.
- Deposits.
- Refunds.
- Maintenance.
- Inspections.
- Reports.
- AI Assistant.
- Employees.
- Roles and permissions.
- Branches.
- Business settings.

## Customer screens

- Home.
- Categories.
- Products.
- Product details.
- Availability.
- Booking checkout.
- Payment.
- Booking confirmation.
- Customer dashboard.
- My reservations.
- Rental history.
- Payments.
- Documents.
- Profile.

## Design standards

Use a clean, modern, professional, flat SaaS design.

Requirements:

- Responsive layout.
- Desktop-first admin dashboard.
- Mobile-friendly customer experience.
- Light and dark modes.
- Consistent spacing.
- Reusable components.
- Consistent typography.
- Accessible forms.
- Data tables.
- Search and filters.
- Pagination.
- Sorting.
- Calendar views.
- Status badges.
- Skeleton loading.
- Empty states.
- Error states.
- Confirmation dialogs.
- Toast notifications.
- Breadcrumbs.
- Role-based navigation.

Avoid cluttered interfaces and excessive nested expandable tables.

Use dedicated detail pages or side panels for records with multiple sub-items.

Do not implement decorative or nonfunctional UI elements.

Every button, form, filter, navigation link, and action must have a working implementation.

---

# 22. SECURITY AND COMPLIANCE

Implement:

- Secure authentication.
- Granular RBAC.
- Tenant isolation.
- Request validation.
- Rate limiting.
- CSRF protection where applicable.
- XSS protection.
- SQL injection prevention.
- Secure file uploads.
- Signed storage URLs.
- Password hashing.
- Secure session management.
- Webhook verification.
- Idempotent financial operations.
- Audit logs.
- Security event logging.
- Encrypted backups.
- Secret management.
- Sensitive data minimization.

Consider Philippine Data Privacy Act requirements and applicable NPC guidance.

Prepare for applicable BIR invoicing and tax requirements, and obtain appropriate compliance validation before production deployment.

---

# 23. API DESIGN

Use REST API versioning:

/api/v1

Implement documented endpoints for:

- Authentication.
- Users.
- Tenants.
- Branches.
- Roles.
- Permissions.
- Subscriptions.
- Billing.
- Categories.
- Products.
- Assets.
- Inventory.
- Resources.
- Pricing.
- Availability.
- Bookings.
- Rentals.
- Contracts.
- Inspections.
- Payments.
- Deposits.
- Refunds.
- Maintenance.
- Customers.
- Notifications.
- Reports.
- AI Assistant.
- Documents.
- Audit logs.

Use consistent response structures, validation errors, pagination, filters, and sorting.

Generate Swagger/OpenAPI documentation.

---

# 24. TESTING AND QUALITY ASSURANCE

Implement unit, integration, API, E2E, security, and performance tests.

Essential E2E scenarios:

1. Register tenant.
2. Complete onboarding.
3. Create branch.
4. Create employees.
5. Configure roles.
6. Create categories.
7. Create rental products.
8. Register assets.
9. Configure rates.
10. Search availability.
11. Create customer account.
12. Submit online booking.
13. Create staff-assisted booking.
14. Attempt overlapping reservations.
15. Confirm booking.
16. Process payment.
17. Collect deposit.
18. Generate contract.
19. Check out rental.
20. Extend rental.
21. Return rental.
22. Record damage.
23. Calculate late fees.
24. Deduct approved deposit.
25. Refund remaining deposit.
26. Complete transaction.
27. Verify inventory.
28. Verify financial ledger.
29. Generate reports.
30. Use AI Assistant.
31. Test subscription entitlements.
32. Verify tenant isolation.

Test all three inventory models.

Test hourly, daily, weekly, and monthly rentals.

Test concurrency and booking race conditions.

Test webhook retries and duplicate payments.

Do not claim a test passes unless it was actually executed.

---

# 25. PERFORMANCE AND SCALABILITY

Implement:

- Database indexing.
- Efficient queries.
- Pagination.
- Redis caching where appropriate.
- Background job processing.
- Queue retries.
- Connection pooling.
- Efficient file storage.
- Optimized frontend loading.
- Lazy loading.
- Image optimization.
- Monitoring.
- Error tracking.

Ensure booking allocation and payment processing remain transactionally safe under concurrent requests.

Avoid premature microservice architecture.

---

# 26. DEVOPS AND DEPLOYMENT

Provide:

- Dockerfiles.
- Docker Compose.
- Development environment.
- Staging environment.
- Production environment.
- Environment templates.
- Database migration commands.
- Seed scripts.
- Health checks.
- CI/CD.
- Automated testing.
- Backup procedures.
- Restore procedures.
- Logging.
- Monitoring.
- Deployment documentation.

Separate all secrets from source control.

Never commit real production credentials.

---

# 27. REQUIRED DOCUMENTATION

Create:

docs/
  architecture/
    system-architecture.md
    module-architecture.md
    multi-tenancy.md

  database/
    erd.md
    database-schema.md
    migrations.md

  api/
    api-reference.md
    authentication.md

  modules/
    saas.md
    inventory.md
    booking.md
    rentals.md
    payments.md
    customers.md
    maintenance.md
    ai-assistant.md
    reports.md

  security/
    security-architecture.md
    threat-model.md
    tenant-isolation.md

  deployment/
    local-development.md
    staging.md
    production.md
    backup-recovery.md

  testing/
    testing-strategy.md
    e2e-scenarios.md
    audit-report.md

Also maintain:
- README.md
- CHANGELOG.md
- .env.example
- API documentation
- Database ERD
- Development setup instructions.

---

# 28. DEVELOPMENT EXECUTION STRATEGY

Do not attempt to implement the entire platform in one unreviewed code-generation operation.

Execute the following phases sequentially:

PHASE 1: Project architecture and infrastructure.
PHASE 2: Authentication, tenant isolation, and RBAC.
PHASE 3: SaaS administration and subscription management.
PHASE 4: Universal rental category and inventory engine.
PHASE 5: Rental configuration and pricing engine.
PHASE 6: Availability and booking engine.
PHASE 7: Rental transactions and contracts.
PHASE 8: Payments and financial management.
PHASE 9: Customer portal and public booking website.
PHASE 10: Maintenance and notifications.
PHASE 11: Reporting and AI Assistant.
PHASE 12: Comprehensive audit, security, E2E, and production deployment.

For each phase:

1. Inspect existing implementation.
2. Review dependencies.
3. Review relevant database schema.
4. Create an implementation plan.
5. Identify affected modules.
6. Implement backend.
7. Implement frontend.
8. Implement migrations.
9. Add automated tests.
10. Run lint.
11. Run type checking.
12. Run build.
13. Run relevant tests.
14. Review security.
15. Update documentation.
16. Report completed work and unresolved issues.

Do not skip existing code inspection.

Do not duplicate existing functionality.

Do not introduce unnecessary dependencies.

Do not silently change established architecture.

Do not use mock data as production business data.

Use seed data only for development and testing.

---

# 29. ACCEPTANCE CRITERIA

The platform is considered ready only when:

- All three application experiences work.
- Multiple tenants can operate independently.
- Tenant isolation is verified.
- Subscription entitlements are enforced.
- All rental categories are configurable.
- Serialized assets work.
- Quantity-based inventory works.
- Bookable resources work.
- All rental durations work.
- Pricing calculations are accurate.
- Double booking is prevented.
- Online and staff bookings work.
- Complete rental lifecycle works.
- Financial records reconcile.
- Deposits and refunds work.
- Contracts can be generated and retrieved securely.
- Customer portal works.
- Public booking website works.
- Maintenance works.
- Notifications work.
- Reports use actual database data.
- AI_PROVIDER=heuristic works independently of external LLM APIs.
- Security tests pass.
- Critical E2E workflows pass.
- Database migrations are reproducible.
- Backup and restore are verified.
- Production deployment is documented.

---

# 30. INITIAL EXECUTION INSTRUCTIONS

Begin by inspecting the entire existing repository.

Determine:

- Current project structure.
- Existing frameworks.
- Existing database.
- Existing dependencies.
- Existing modules.
- Existing code quality.
- Missing components.
- Architecture conflicts.
- Potential security issues.

Then create:

1. PROJECT_ANALYSIS.md
2. IMPLEMENTATION_PLAN.md
3. ARCHITECTURE.md
4. DATABASE_DESIGN.md
5. DEVELOPMENT_ROADMAP.md

Identify any existing implementation that can be reused.

Do not destroy or unnecessarily replace existing working code.

After presenting the initial analysis and implementation plan, begin Phase 1 unless a critical architectural decision requires approval.

Continue implementation phase by phase, verifying each milestone before progressing.

Maintain a progress checklist in the repository.

Be transparent about incomplete work, failing tests, unresolved issues, and assumptions.

The goal is a genuinely functional, secure, maintainable, production-ready commercial SaaS platform — not just a visually complete prototype.

START WITH REPOSITORY INSPECTION AND ARCHITECTURE PLANNING.