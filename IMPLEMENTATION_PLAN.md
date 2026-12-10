# RentFlow — Implementation Plan

Each phase follows the 16-step loop from the specification: inspect → plan → backend → frontend → migrations → tests → lint → typecheck → build → run tests → security review → docs → report. A phase is not closed until its exit criteria have been verified by actually running the commands.

## Phase 1 — Architecture and infrastructure

**Deliverables**

- pnpm + Turborepo monorepo: `apps/{api,worker,web}`, `packages/{config,types,validation,ui,sdk}`.
- Shared TypeScript and ESLint configuration; Prettier; `.editorconfig`; `.gitattributes`; `.gitignore`.
- Environment schema (Zod) that fails fast on invalid configuration; `.env.example`.
- API bootstrap: versioned prefix, response envelope, global exception filter, Zod validation pipe, request ID, pino logging, helmet, CORS, Swagger, `/health/live` and `/health/ready`.
- Prisma set up against PostgreSQL with the three database roles and required extensions.
- Worker bootstrap with BullMQ connection and a health heartbeat.
- Web bootstrap: Tailwind 4, theme tokens, light/dark mode, base layout, API health indicator page.
- Docker Compose for PostgreSQL, Redis, RustFS (S3), Mailpit; Dockerfiles for api, worker, web.
- GitHub Actions: install, lint, typecheck, test, build.
- README, CHANGELOG, PROGRESS checklist, docs skeleton.

**Exit criteria:** `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` succeed; compose services report healthy; `/health/ready` returns 200 against the running stack.

## Phase 2 — Authentication, tenant isolation, RBAC

- Tables: identity group, `tenants`, `tenant_memberships`, `audit_logs`, `security_events`.
- Registration (tenant + owner), login, logout, refresh rotation with reuse detection, email verification, forgot/reset password, lockout, login history, session list and revoke, invitations, optional TOTP MFA, password policy.
- Request context, `TenantPrisma`, RLS policies and the `db:verify` check.
- Permission catalogue, system roles, custom roles, branch-scoped assignments, `@RequirePermissions` guard.
- Rate limiting on auth endpoints; CSRF protection.
- Web: auth screens, session handling, protected layouts, permission-driven navigation.

**Exit criteria:** isolation test suite proves tenant A cannot read or write tenant B through the API or directly through `rentflow_app` with a wrong `app.tenant_id`; refresh-token reuse revokes the family.

## Phase 3 — SaaS administration and subscriptions

- Tables: SaaS group, `branches`, `business_settings`, `business_hours`, `holidays`.
- Plans and entitlements (data-driven), trials, monthly/annual cycles, upgrade/downgrade with proration, cancellation, renewals, failed-payment handling, expiry, invoices.
- Entitlement and limit guards enforced in the API; usage counters.
- Tenant approval, activation, suspension, archiving; platform audit log; support tickets; platform settings.
- Tenant admin: business profile, branding, branches, employees, roles, policies, custom domain verification.
- Web: Super Admin screens; tenant settings screens.

**Exit criteria:** exceeding a plan limit is rejected by the API regardless of the client; suspended tenants are locked out.

## Phase 4 — Category and inventory engine

- Tables: catalogue, inventory, resources groups.
- Configurable categories with attribute definitions and validation; default category templates seeded per tenant on request.
- Products, variants, images, bundles, add-on links.
- Serialized assets, quantity balances, bookable resources; movements, adjustments, transfers, retirement; condition history.
- Barcode/QR generation, bulk import/export (CSV), search and filters.
- Web: categories, products, assets, inventory screens.

**Exit criteria:** all three inventory models can be created and listed; attribute validation rejects invalid values; no category-specific column exists on the product table.

## Phase 5 — Rental configuration and pricing

- Tables: pricing group.
- Duration rules, buffers, advance window, blackout dates, cancellation/extension/late-fee/deposit policies.
- Pure pricing engine with all pricing models and the full breakdown; snapshot serialisation.
- Quote endpoint.
- Web: pricing and rule management, quote preview.

**Exit criteria:** a table-driven unit suite covers every pricing model, rule precedence, tax inclusive/exclusive, and rounding; identical inputs always produce identical output.

## Phase 6 — Availability and booking

- Tables: booking group, with exclusion constraints.
- Availability search for the three models, timezone-aware, honouring hours, holidays, buffers, blocks.
- Booking creation (online, staff, walk-in, API), holds with expiry, approval, confirmation, cancellation, rescheduling, extension, recurrence, multi-item, waitlist, status history, notes, attachments.
- Calendar and timeline endpoints.
- Web: booking calendar, timeline, booking list and detail, staff booking wizard.

**Exit criteria:** concurrency tests fire parallel requests for the same asset, the same court slot, and the last quantity unit; exactly the permitted number succeed and the rest get HTTP 409.

## Phase 7 — Rental transactions and contracts

- Tables: rentals, inspections, documents groups.
- Check-out and check-in workflows with prerequisite verification, inspections with photos, readings, extensions, additional charges, overdue tracking.
- Contract templates with versioning, dynamic fields, PDF generation, digital acknowledgment, e-signature provider interface.
- Private storage with signed URLs and download history.
- Web: rental desk, check-out/check-in flows, contracts.

**Exit criteria:** a booking can be taken from CONFIRMED to COMPLETED with asset states updated correctly; contracts are retrievable only through authorised, short-lived URLs.

## Phase 8 — Payments and finance

- Tables: financial group.
- Payment provider adapter interface; manual providers (cash, bank transfer with verification); gateway adapter skeleton with signature-verified webhooks.
- Allocation, receipts, deposits (collect, deduct, refund), refunds, late fees, damage charges, outstanding balances.
- Double-entry ledger with posting rules; idempotency middleware.
- Financial reports listed in the specification.
- Web: payments, deposits, refunds, ledger views.

**Exit criteria:** ledger debits equal credits for every scenario; replayed requests and replayed webhooks create no duplicate; deposits never appear as revenue until deducted.

## Phase 9 — Public site and customer portal

- Public tenant resolution by slug and verified custom domain.
- Catalogue, category and product pages, search, filters, availability calendar, quote, add-ons, registration, checkout, payment, confirmation, SEO metadata.
- Portal: dashboard, bookings, active rentals, history, payments, deposits, receipts, contracts, extension/cancellation/reschedule requests, support, notifications, profile.

**Exit criteria:** a customer can only ever see their own records (tested); online checkout produces a booking that staff can process.

## Phase 10 — Maintenance and notifications

- Tables: maintenance and notifications groups.
- Requests, work orders, preventive schedules, downtime blocks, costs, damage follow-up.
- Notification engine: templates (platform defaults, tenant overrides), channels (email, SMS adapter, in-app), BullMQ processing, retries, delivery logs, scheduled reminders, preferences.

**Exit criteria:** an asset under maintenance cannot be allocated; every listed notification event produces a delivery record.

## Phase 11 — Reports and AI assistant

- Dashboard metrics, operational, financial, and analytics reports with date/branch/category/type filters; CSV export.
- AI module with heuristic provider, all twelve features, conversations, feedback, recommendations.

**Exit criteria:** every report number is traceable to a query over real rows; the assistant works with no external credentials and returns only data the caller is permitted to see.

## Phase 12 — Audit, security, E2E, deployment

- Full Playwright run of the 32 E2E scenarios.
- Security test suite (authentication, authorisation, isolation, injection, upload, rate limiting, webhook forgery).
- Load test of booking and payment paths.
- Staging and production deployment manifests, backup and restore verified by performing a restore.
- `docs/testing/audit-report.md` listing what passed, what failed, and what remains.

## Cross-cutting rules

- No mock data in production code paths. Seeds are for development and testing.
- No UI control without a working implementation behind it.
- No test is reported as passing unless it was executed in that session.
- New dependencies require a stated reason in the phase report.
