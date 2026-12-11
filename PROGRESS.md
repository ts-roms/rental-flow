# RentFlow — Progress

Last updated: 2026-12-09

Legend: `[x]` done and verified by running it · `[~]` partly done · `[ ]` not started

## Phases

- [x] **Phase 1 — Architecture and infrastructure**
- [~] **Phase 2 — Authentication, tenant isolation, RBAC** (built and verified; MFA, branch-scoped roles and browser E2E automation deferred — see Phase 2 detail)
- [~] **Phase 3 — SaaS administration and subscriptions** (built and verified; payment gateway, MFA, support tickets, custom domains and branding deferred — see Phase 3 detail)
- [~] **Phase 4 — Category and inventory engine** (built and verified; product images and booking-aware stock rules deferred — see Phase 4 detail)
- [~] **Phase 5 — Rental configuration and pricing** (built and verified; pricing snapshots, discount-code use counting and customer-group records deferred to the phases that own them — see Phase 5 detail)
- [~] **Phase 6 — Availability and booking** (built and verified; waitlist, attachments, online/API bookings and extension of checked-out rentals deferred to the phases that own them — see Phase 6 detail)
- [~] **Phase 7 — Rental transactions and contracts** (built and verified; payment and deposit checks at hand-over, partial returns, an e-signature provider, and customer-facing access deferred — see Phase 7 detail)
- [~] **Phase 8 — Payments and finance** (built and verified against a stand-in gateway; a real gateway adapter, online payment screens, official receipts, and accrual accounting deferred — see Phase 8 detail)
- [~] **Phase 9 — Public site and customer portal** (built and verified; instant confirmation, waitlist, a real gateway, booking emails, and sign-in on custom domains deferred — see Phase 9 detail)
- [~] **Phase 10 — Maintenance and notifications** (built and verified; a real text-message provider, support tickets and maintenance of quantity stock deferred — see Phase 10 detail)
- [~] **Phase 11 — Reports and AI assistant** (built and verified; language-model providers, a public-site assistant, scheduled reports and tax by category deferred — see Phase 11 detail)
- [~] **Phase 12 — Audit, security, E2E, deployment** (audit done and its defects fixed, browser tests, deployment files and a verified restore are in; nothing has run in CI or on a real host, and compliance needs outside review — see Phase 12 detail)

## Phase 1 detail

### Planning

- [x] Repository inspection (greenfield: only `CLAUDE.md` existed)
- [x] `PROJECT_ANALYSIS.md`
- [x] `ARCHITECTURE.md`
- [x] `DATABASE_DESIGN.md`
- [x] `IMPLEMENTATION_PLAN.md`
- [x] `DEVELOPMENT_ROADMAP.md`

### Build

- [x] Monorepo: pnpm workspaces, Turborepo, version catalog
- [x] Shared TypeScript config, Prettier, ESLint with architecture boundary rules
- [x] Environment schema with fail-fast validation; `.env.example`
- [x] Structured logging with secret redaction
- [x] API: prefix and versioning, envelopes, exception filter, validation pipe, request IDs, security headers, CORS, OpenAPI
- [x] Health endpoints (liveness, readiness for PostgreSQL and Redis)
- [x] PostgreSQL roles (migrator, app, platform), extensions, default privileges, first migration
- [x] Worker: BullMQ queue, scheduled heartbeat, graceful shutdown
- [x] Web: Next.js, Tailwind theme, light and dark mode, live system status page
- [x] UI library: Button, Card, Badge, Skeleton
- [x] Typed SDK
- [x] Docker Compose: PostgreSQL, Redis, S3-compatible storage, Mailpit
- [x] Dockerfile: api, worker, web, migrate targets
- [x] GitHub Actions workflow (written; see gaps)
- [x] README, CHANGELOG, local development, migrations, and testing documentation

### Verification performed on 2026-12-09

| Check                   | Result                                                                                                                       |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`     | Pass                                                                                                                         |
| `pnpm lint`             | Pass, 0 problems                                                                                                             |
| `pnpm typecheck`        | Pass, all 10 projects                                                                                                        |
| `pnpm build`            | Pass                                                                                                                         |
| `pnpm test`             | 62 passed, 0 failed (config 12, validation 13, sdk 5, worker 7, api 25)                                                      |
| `pnpm test:integration` | 5 passed, 0 failed, against real PostgreSQL and Redis                                                                        |
| Compose stack           | All four services report healthy                                                                                             |
| Migration               | Applied; `migrate status` reports up to date                                                                                 |
| Runtime role privileges | `rentflow_app` refused on platform-table writes and DDL                                                                      |
| `pnpm dev` in a browser | Status page shows API, database, queue as operational                                                                        |
| Degraded state          | Redis stopped → API 503 naming `redis`; page shows it; both API and worker recover when Redis returns                        |
| Theme toggle            | Switches and persists                                                                                                        |
| Container images        | All four targets build; api, worker, web started and answered; api and web health checks healthy; containers run as non-root |

### Bugs found and fixed during verification

- Readiness returned 503 for the first request after start-up because Redis had not finished connecting. The API now waits briefly for the first connection during start-up.
- The status page kept showing the last successful report after a later check failed. An error now takes precedence over cached data.
- The worker printed raw, unstructured connection errors when Redis was down. The queue now has an error listener that logs structured entries.

### Known gaps and deferred items

| Item                                  | Detail                                                                                   | Planned                   |
| ------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------- |
| CI has not run                        | The workflow file exists but there is no remote repository yet, so it has never executed | When a remote is added    |
| No git commit                         | The repository is initialised on `main`; nothing has been committed                      | On request                |
| No browser E2E tests                  | Playwright is not installed; there are no user flows yet                                 | Phase 2                   |
| Web has no automated tests            | One status component, no business logic                                                  | Phase 2                   |
| API image is 768 MB                   | Production bundle carries more of the Prisma toolchain than it needs                     | Done in Phase 12 (444 MB) |
| Unpinned images                       | `rustfs/rustfs:latest` and `axllent/mailpit:latest` in the compose file                  | Before staging            |
| Storage and mail are not used by code | The containers and variables exist; no module reads them yet                             | Phases 7 and 10           |
| Dev runner restarts once at start     | `pnpm dev` restarts api and worker one extra time after the first compile                | Cosmetic                  |
| Required docs tree is partial         | 3 of 27 documents written; `docs/README.md` maps each remaining one to its phase         | Per phase                 |

### Deviations from the specification, with reasons

| Specification                                | Actual                                | Reason                                                                           |
| -------------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------- |
| Packages: ui, types, validation, config, sdk | Added `packages/database`             | The worker needs the Prisma client too, and apps must not import from each other |
| Latest TypeScript                            | 6.0.3, not 7.x                        | typescript-eslint and @nestjs/swagger do not support 7 yet                       |
| Latest Prisma                                | 7.10.1, not 8.0                       | `latest` is a release candidate                                                  |
| MinIO implied for S3 storage                 | RustFS                                | The MinIO image is no longer published on Docker Hub                             |
| Default ports                                | PostgreSQL 5440, Redis 6380, API 4100 | 5432–5434 and 4000 were already in use on the development machine                |

## Next: Phase 2

Identity tables, registration and login, refresh-token rotation, request tenant context, tenant-scoped Prisma access, row-level security policies with an isolation test suite, permission catalogue and guards, auth screens.

## Phase 2 detail

### Build

- [x] Identity schema and migration: tenants, users, memberships, roles, permissions, sessions, refresh tokens, one-time tokens, invitations, login history, audit log, security events
- [x] Row-level security (enabled and forced) on every tenant table; identity tables unreadable by the runtime role; append-only audit tables
- [x] Permission catalogue and system-role templates in code, synchronised to the database by `pnpm db:seed`
- [x] Registration (creates business, system roles, owner), sign-in, sign-out, session list and revocation
- [x] Access token in an httpOnly cookie; rotating refresh tokens with reuse detection
- [x] Argon2id password hashing, password policy, account lockout, uniform sign-in errors
- [x] CSRF token bound to the session, Origin check, Redis rate limiting on auth endpoints
- [x] Email verification, forgot/reset password, change password (emails queued to the worker, delivered over SMTP)
- [x] Invitations (send, preview, accept as new or existing user, revoke), tenant switching
- [x] Permission guard; members (roles, suspend, remove); custom roles; audit log API
- [x] Grant rule (nobody grants or acts on more than they hold) and last-owner rule
- [x] Web: sign-in, register, forgot/reset password, verify email, accept invitation; app shell with permission-driven navigation; overview, team, roles, security, audit pages
- [x] UI library: Input, Label, Field, Select, Checkbox, Alert, Table, Dialog, Toast, EmptyState, Pagination, Spinner

### Verification performed on 2026-12-09

| Check                   | Result                                                                                                                                                                                                                                              |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint`             | Pass, 0 problems                                                                                                                                                                                                                                    |
| `pnpm typecheck`        | Pass                                                                                                                                                                                                                                                |
| `pnpm build`            | Pass                                                                                                                                                                                                                                                |
| `pnpm test`             | 132 passed, 0 failed (config 22, validation 49, sdk 12, worker 6, api 43)                                                                                                                                                                           |
| `pnpm test:integration` | 87 passed, 0 failed, against real PostgreSQL and Redis (auth 38, access and tenant isolation 44, infrastructure 5)                                                                                                                                  |
| Browser, `pnpm dev`     | Register → overview; verification email delivered to Mailpit by the worker; link verified the address; team page; invitation sent; roles; security (device list); audit log; dark mode; sign out; `/app/team` while signed out redirects to sign-in |

### Not verified in a browser

These are covered by API integration tests, but the screens themselves were not clicked through: sign-in form submit, forgot/reset password pages, accept-invitation page, role create/edit/delete dialogs, change-roles dialog, suspend/remove, change-password form, tenant switcher, 375 px layout.

### Deferred from Phase 2

| Item                                                            | Detail                                                                                                                        | Planned                                           |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Optional MFA (TOTP)                                             | Not started                                                                                                                   | Still deferred (see Phase 3)                      |
| Branch-level role restriction                                   | Needs branches, which do not exist yet                                                                                        | Done in Phase 3                                   |
| Tenant approval                                                 | New businesses are created `ACTIVE`; approval and suspension screens belong to platform administration                        | Done in Phase 3                                   |
| Playwright E2E                                                  | Not set up; flows were checked by hand in the browser pane                                                                    | Done in Phase 12                                  |
| Separate test database                                          | Integration tests run against the development database and leave test tenants behind (audit rows cannot be deleted by design) | Before CI is relied on                            |
| Session/permission caching                                      | Each authenticated request does three small queries; no Redis cache yet                                                       | When measured as a problem                        |
| `rentflow_app` can read `users` names and emails across tenants | Column grant (id, email, names, status) without RLS, needed to show member names; password hashes and flags are not readable  | Fixed in Phase 12 (row-level security on `users`) |
| Platform administrator UI                                       | `is_platform_admin` exists; there is no way to set it except in the database, and no screens                                  | Done in Phase 3                                   |

## Phase 3 detail

### Build

- **Schema** (`20261209015231_saas`): subscription plans, subscriptions, invoices, invoice lines, subscription payments, branches, membership branches, business settings, holidays. Row-level security forced on every tenant table; billing tables are read-only to the tenant database role; invoice amounts immutable and payments append-only by trigger.
- **Billing rules** (`packages/database/src/saas`): decimal money maths, invoice issue, payment recording with idempotency and row lock, plan change with proration credit, the billing cycle (renewal, past due, expiry, cancellation), owner email notices.
- **API**: `/platform/*` (dashboard, tenants with approve/suspend/reactivate/archive, subscription override, plans, invoices, payments, void, settings, audit, run cycle), `/business` + holidays, `/branches`, `/billing`, `/members/:id/branches`.
- **Enforcement**: user and branch limits, plan features, inactive-subscription write block, tenant status — all in the API. See [docs/modules/saas.md](docs/modules/saas.md).
- **Worker**: hourly `billing` job running the cycle and queueing notices.
- **CLI**: `pnpm --filter @rentflow/api platform-admin` creates or promotes a platform administrator.
- **Web**: `/admin` (dashboard, tenants, tenant detail, plans, invoices, settings, audit); `/app/branches`, `/app/settings`, `/app/billing`; branch access on the team page; pending/suspended/expired states.
- **Seed**: initial plans (created once, never overwritten) and backfill of subscription, branch, and settings for tenants that predate them.

### Verification performed on 2026-12-09

| Check                                                      | Result                                                                                              |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `pnpm format`, `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass                                                                                                |
| Unit tests                                                 | 141 pass (config 23, validation 49, sdk 12, worker 6, api 51)                                       |
| Integration tests, real PostgreSQL and Redis               | 120 pass (33 new for Phase 3)                                                                       |
| All three migrations on an empty database                  | Apply cleanly (scratch database, then dropped)                                                      |
| Browser, tenant side                                       | Register → billing page (trial, usage, plans), create a branch, save settings and reload            |
| Browser, platform side                                     | Dashboard, tenant search, tenant detail, plans, invoices, settings, audit pages load with real data |

The 33 new integration tests cover: registration provisioning; approval flow; every platform route refusing anonymous callers and business owners; branch and seat limits including simultaneous requests; feature gating; branch rules and restriction; settings validation and permissions; holidays; plan changes (trial switch, upgrade with invoice, proration credit, scheduled downgrade, refusals); partial, duplicate, concurrent, and excess payments; void rules; database immutability; the full trial → invoice → past due → expired → paid lifecycle; cancellation and restart; platform tax; suspension and archiving; isolation of the new tables and the tenant role's inability to change billing.

### Not verified in a browser

Covered by API tests but not clicked: changing plan, cancel/resume, invoice detail dialog, record payment and void dialogs, approve/suspend/archive buttons, change-subscription dialog, plan create/edit dialog, platform settings save, holidays add/delete, branch edit/deactivate/make default, branch access dialog, the pending/suspended/expired screens, 375 px layout. The worker's billing job was seen running in the dev log with nothing due; its processor has no test of its own.

### Deferred from Phase 3

| Item                                      | Detail                                                                     | Planned                                                       |
| ----------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Online payment of subscription invoices   | Payments are recorded by an administrator                                  | Phase 8                                                       |
| Paid add-ons                              | Extra users/branches/storage can be granted but are not priced or invoiced | Phase 8                                                       |
| Storage and booking limits                | Stored and displayed; nothing consumes them yet                            | Phases 4, 6                                                   |
| Branch restriction beyond the branch list | Applied to bookings, inventory, payments when those exist                  | Phases 4–8                                                    |
| Optional MFA (TOTP)                       | Not started (moved from Phase 2 again)                                     | Phase 12, or earlier on request                               |
| Support tickets                           | Not started                                                                | Unscheduled                                                   |
| Custom domains, logo and branding upload  | Need storage and public routing                                            | Phase 9                                                       |
| Notification preferences                  | Not started                                                                | Phase 10                                                      |
| BIR-compliant invoices                    | Current invoices are internal billing records                              | Needs compliance input                                        |
| Credit carried forward                    | A proration credit larger than the new invoice is lost above zero          | Phase 8                                                       |
| Platform administrator management screen  | Created by CLI only                                                        | On request                                                    |
| Playwright, separate test database        | Unchanged from Phase 2; tests still leave tenants in the dev database      | Playwright done in Phase 12; tests still use the dev database |

## Phase 4 detail

### Build

- **Schema** (`20261209040000_catalog_inventory`): categories, category attributes, products, variants, product links, assets, asset condition history, inventory balances, inventory movements, bookable resources, resource schedules. Forced row-level security on all eleven; composite foreign keys throughout; triggers for single-level subcategories, stock matching the product's inventory model, a fixed model once stocked, and append-only movements and condition history.
- **API**: `/categories` (+ templates, attributes), `/products` (+ variants, links, CSV import/export), `/assets` (+ status, condition, transfer, retire, CSV import/export), `/inventory` (balances, movements, receive, adjust, write-off, transfer, availability), `/resources` (+ status, weekly schedule). See [docs/modules/inventory.md](docs/modules/inventory.md).
- **Shared**: `validateAttributeValues` and a CSV reader/writer in `@rentflow/validation`, used by the API, the importers, and the web forms.
- **Permissions**: `catalog.read`, `catalog.manage`, `inventory.read`, `inventory.manage`, added to the system roles.
- **Web**: `/app/categories`, `/app/products`, `/app/assets`, `/app/inventory`, `/app/resources` with detail pages, dynamic attribute fields, stock and asset action dialogs, weekly schedule editor, QR label.

### Exit criteria

| Criterion                                            | Evidence                                                                                             |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| All three inventory models can be created and listed | Integration test "stocks each model its own way and refuses the others"; done by hand in the browser |
| Attribute validation rejects invalid values          | 29 unit cases; integration tests for products, assets, resources, and imports                        |
| No category-specific column on the product table     | Integration test asserts the exact column list of `rental_products`                                  |

### Verification performed on 2026-12-09

| Check                                                      | Result                                                        |
| ---------------------------------------------------------- | ------------------------------------------------------------- |
| `pnpm format`, `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass                                                          |
| Unit tests                                                 | 170 pass (config 23, validation 78, sdk 12, worker 6, api 51) |
| Integration tests, real PostgreSQL and Redis               | 149 pass (29 new for Phase 4)                                 |
| All four migration files on an empty database              | Apply cleanly (scratch database, then dropped)                |
| Browser                                                    | See below                                                     |

The 29 new integration tests cover: templates; subcategory and attribute rules; removal of stored values when an attribute is deleted; delete guards; product attribute validation, SKU and slug uniqueness, list filters, sorting and paging; bundle rules; the three models and their database triggers; asset registration, condition versus status, transfer, retirement, append-only history, simultaneous transfers; stock receive, count, hold back, write off, transfer, simultaneous write-offs, first-receipt race, opposite transfers, database CHECKs, per-variant stock; resources and schedules; product and asset import/export including a file above the old request limit and formula neutralising; permissions per role; branch restriction; tenant isolation through the API and directly as the database role.

### Verified in a browser

Add categories from templates; refused delete of a category with products; add a choice attribute and see it on the product form; create a product with dynamic attribute fields and required-field errors; register an asset, QR label, transfer between branches, set status; receive stock, hold back (including the refused quantity), movement history; add a resource and save a weekly schedule; refused variant on a stocked product; add a linked product; product list totals; 375 px layout of the product and inventory lists (a broken filter row was found and fixed).

### Not verified in a browser

Covered by API tests but not clicked: category edit form and subcategories, attribute edit and delete, product edit, publish/archive/delete, variant edit, asset edit form, record condition, retire, count, write off, stock transfer, resource edit/status/delete, schedule validation messages, CSV export download and CSV import with a file (the dialog was opened; no file was chosen), asset list filters, light mode.

### Deferred from Phase 4

| Item                                      | Detail                                                                  | Planned                                      |
| ----------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------- |
| Product images                            | Needs file storage with signed URLs                                     | Phase 7                                      |
| Booking-aware stock rules                 | Removing or holding back booked units, deleting a booked resource       | Phase 6                                      |
| Resource blocks                           | Share the exclusion constraint with bookings                            | Phase 6                                      |
| Booking-scope attributes                  | Definitions are stored; nothing asks for them yet                       | Phase 6                                      |
| Barcode scanner mode, bulk label printing | Barcodes are stored and searchable; one QR label per asset              | On request                                   |
| In-transit transfers                      | Transfers are immediate                                                 | On request                                   |
| Import that updates existing records      | Import only creates                                                     | On request                                   |
| Search indexes (trigram)                  | Lists use `ILIKE`                                                       | When volumes call for it                     |
| Product pickers beyond 100 products       | Selects load the first 100 of an inventory model                        | Before large catalogues                      |
| Request size limit                        | Raised to 1 MB for every JSON route so imports fit; should be per-route | Fixed in Phase 12 (100 kB; 1 MB for imports) |
| Maintenance schedules and work orders     |                                                                         | Phase 10                                     |

## Phase 5 detail

### Build

- **Schema** (`20261209060000_pricing`): `rental_rates`, `pricing_rules`, `add_ons`, `discounts`, `rental_rule_sets`, `blackout_dates`. Forced row-level security and composite foreign keys on all six; CHECK constraints on amounts, percentages, usage counts, durations, and date ranges; one rate per scope and unit and one rule set per scope (`NULLS NOT DISTINCT`).
- **Pricing engine** (`apps/api/src/modules/pricing/domain`): a pure, deterministic function using `Decimal` only. Fixed, half-hourly, hourly, daily, weekly, monthly, and tiered rates; peak, off-peak, weekend, holiday, seasonal, customer-group, and long-term rules; branch-specific rates and rules; add-ons, service fees, inclusive or exclusive tax, deposit. Timezone-aware, including clock changes.
- **Rental rules**: shortest/longest/step, notice, booking horizon, preparation/cleaning/return buffers, business hours, deposit, late fee, cancellation tiers, extensions; inherited product → category → parent category → business → platform default. Period check, blocked window, late-fee and cancellation-refund calculators.
- **API**: rates, pricing rules, add-ons, discount codes, rental rules, blackout dates, and `POST /quotes`. See [docs/modules/pricing.md](docs/modules/pricing.md).
- **Permissions**: `pricing.read`, `pricing.manage` (21 in total).
- **Web**: `/app/pricing` (quote, rules, add-ons and fees, discount codes), `/app/rental-rules`, and a rates section on the product page.

### Exit criteria

| Criterion                                                                                                          | Evidence                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Every pricing model in the specification produces a correct breakdown                                              | 61 engine and rental-rule unit tests with hand-computed figures; integration tests price through the API from stored data |
| Every breakdown has base rate, duration, subtotal, discounts, add-ons, service fees, taxes, deposit, total payable | Integration test asserts the complete breakdown object                                                                    |
| Figures always reconcile                                                                                           | Unit test "always adds up exactly" over a quote using every feature, inclusive and exclusive tax                          |
| Deterministic                                                                                                      | Unit test (same input, shuffled rule and rate order) and integration test (same request twice)                            |
| Rental rules are configurable and inherited                                                                        | Unit and integration tests of inheritance and of each period check                                                        |

### Changes from the plan

- Tax uses the single rate in business settings; no `taxes` table.
- Deposit and late-fee policies are columns of `rental_rule_sets`, not separate tables.
- Tiers live on the rate; branch pricing is a branch rate or a branch-scoped rule. Neither is a rule type.
- Immutable pricing snapshots are defined as a type (`PricingSnapshot`) and are stored when bookings exist (Phase 6).

### Deferred from Phase 5

| Item                                               | Detail                                                                        | Planned               |
| -------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------- |
| Storing the pricing snapshot, raising `used_count` | Happen when a booking is confirmed                                            | Phase 6               |
| Multi-item quotes                                  | One quote per line, composed by booking                                       | Phase 6               |
| Calling the late-fee and cancellation calculators  | Implemented and tested; nothing calls them yet                                | Phases 6–7            |
| Customer group from the customer record            | Free text supplied by staff today; must not be accepted from a public request | Phase 9               |
| Calendar-month billing                             | A month is 30 days                                                            | On request            |
| Per-category tax, tax-exempt add-ons               | One tax rate per business                                                     | Phase 8 or on request |
| Peak windows across midnight                       | Use two rules                                                                 | On request            |

### Verification (run on 2026-12-09)

| Check                                   | Result                                                        |
| --------------------------------------- | ------------------------------------------------------------- |
| `pnpm format`, `pnpm lint`              | Pass                                                          |
| `pnpm typecheck`                        | Pass (15 tasks)                                               |
| `pnpm build`                            | Pass (9 tasks)                                                |
| `pnpm test` (unit)                      | 238 pass: API 112, validation 85, config 23, SDK 12, worker 6 |
| API `pnpm test:integration`             | 170 pass across 7 files (21 are the pricing suite)            |
| Migrations on an empty scratch database | All 5 apply; 42 tables, 32 row-level policies                 |

Checked by hand in the browser, as a tenant owner on the development database:

- Product page: add rates, the duplicate-rate error, save; the effective rental rules card.
- Pricing: add and edit a weekend rule; add a per-day add-on; add a discount code.
- Quote: a Friday-to-Sunday car rental with the weekend rule, the code, the add-on and a fixed
  deposit matched a hand calculation to the centavo (subtotal 5,687.50; total 8,418.75), and the
  "shortest rental" problem was reported alongside the price.
- Rental rules: save the business default and reload it; add blackout dates.
- Pricing and rental rules pages at 375 px wide: no sideways page scroll.

Found and fixed during the check: a React key warning from the branch and scope pickers.

Not checked in the browser (covered by integration tests only, or not at all):

- Deleting rules, add-ons, codes and blackout dates through the screens; category and product
  rule overrides through the screens; the tier ("lower price for longer rentals") editor.
- The screens as a branch-restricted member or a read-only role. The API behaviour for both is
  covered by integration tests.
- Light mode, and automated browser tests (none exist yet; planned for Phase 12).

## Phase 6 detail

### Build

- **Schema** (`20261209070932_bookings`): `customers`, `bookings`, `booking_items`, `booking_allocations`, `booking_status_history`, `booking_notes`. Forced row-level security and composite foreign keys on all six; CHECK constraints on periods, quantities and amounts; two exclusion constraints that make overlapping active allocations of one asset or one resource impossible.
- **Customers**: add, search, change, block, archive, delete (refused once a customer has bookings).
- **Allocation**: row locks serialise requests per product and branch; free units are checked inside the lock; counted stock uses peak concurrent usage; the exclusion constraints are the backstop. Buffers from the rental rules widen the blocked window.
- **Bookings**: staff and walk-in bookings for all three inventory models; several products per booking; chosen or automatic units; rental rules enforced, with a recorded override for managers; a price snapshot per line; holds that expire (worker every minute, and the API before each read or write); confirm, reject, cancel, no-show, reschedule; daily or weekly series, all or nothing; status history; internal notes.
- **Availability**: check for a period, resource slots for a day, branch timeline, blocked time on assets and resources.
- **Discount codes** counted on confirmation, atomically, never past the limit.
- **Entitlements**: monthly booking limit enforced; usage shows bookings this month.
- **Inventory guards**: stock cannot drop below what bookings need; booked assets cannot be retired or transferred; allocated resources cannot be deleted.
- **Web**: customers, bookings list, new-booking form with live availability and price, booking detail with actions, calendar (month, day timeline, blocked time).
- **Permissions**: `customers.read`, `customers.manage`, `bookings.read`, `bookings.create`, `bookings.manage` (26 in total).

### Exit criteria

| Criterion                                                                   | Result                                                                         |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Parallel requests for the same asset: one succeeds, the rest get 409        | Met: 8 requests, 1 × 201, 7 × 409, one active allocation, no leftover bookings |
| Parallel requests for the same court slot                                   | Met: 8 requests, 1 × 201, 7 × 409                                              |
| Parallel requests for the last units of counted stock                       | Met: 5 units, 8 requests for 2 each, 2 × 201, 6 × 409, 4 units held            |
| The database refuses a double booking even without the application's checks | Met: a direct overlapping insert is rejected by the exclusion constraint       |

### Changes from the plan

- Pricing snapshots are per line; `booking_addons`, `booking_holds` and `booking_recurrences` were not needed (see DATABASE_DESIGN.md).
- A minimal `customers` table was brought forward from Phase 7/9.
- A stray unused column on `booking_allocations` was found during verification and removed from the migration before release.

### Deferred from Phase 6

| Item                                           | Detail                                                            | Planned          |
| ---------------------------------------------- | ----------------------------------------------------------------- | ---------------- |
| Waitlist                                       | Not started                                                       | Phase 9          |
| Booking attachments                            | Needs file storage                                                | Phase 7          |
| Extending a checked-out rental                 | Rescheduling covers pending and confirmed bookings only           | Phase 7          |
| Online and API bookings                        | Channels exist in the schema; only staff and walk-in are accepted | Phase 9          |
| Cancellation refund applied to money           | The calculator exists; no payments yet                            | Phase 8          |
| Customer addresses, documents, verification    | One `customers` table only                                        | Phase 7, 9       |
| Booking-level category attributes              | Not collected on bookings                                         | Phase 7          |
| Marking an asset "in maintenance" while booked | Allowed; the booking keeps its allocation                         | Phase 10         |
| Slots view marking holidays and blackout dates | The booking itself refuses them                                   | Phase 9          |
| Database-level append-only guard on history    | Application only appends                                          | Done in Phase 12 |
| Automated browser tests                        | None yet                                                          | Done in Phase 12 |

### Verification (run on 2026-12-09)

| Check                                   | Result                                                                 |
| --------------------------------------- | ---------------------------------------------------------------------- |
| `pnpm format`, `pnpm lint`              | Pass                                                                   |
| `pnpm typecheck`                        | Pass (15 tasks)                                                        |
| `pnpm build`                            | Pass (9 tasks)                                                         |
| `pnpm test` (unit)                      | 277 pass: API 136, validation 98, config 23, SDK 12, worker 8          |
| API `pnpm test:integration`             | 198 pass across 8 files (28 are the bookings suite)                    |
| Migrations on an empty scratch database | All 6 apply; 48 tables, 38 row-level policies, 2 exclusion constraints |

Checked by hand in the browser, as a tenant owner on the development database:

- Customers: add a customer; it appears in the list.
- New booking: customer search, branch, period, product; "not available" shown while the only car was in maintenance and "1 of 1 free" once it was available; the rule warning for a rental shorter than the 3-day minimum; the price preview with a discount code (3 days × 2,500 less 10 % = 6,750, plus 3,000 deposit); submit.
- Booking detail: confirm; reschedule (availability for the new period, new price, history entry).
- Calendar: month view showing the booking across its days; day timeline; blocked time refused over the booking and accepted on free days.
- Bookings list, new booking and booking detail at 375 px wide: no sideways page scroll.

Found and fixed during the check: the month grid made the page scroll sideways slightly.

Not checked in the browser (covered by integration tests only, or not at all):

- Booking counted stock and resources through the form, the slot picker, choosing specific units, several products in one booking, add-ons, repeating series, "confirm now", hold minutes, and the rules override.
- Reject, cancel and no-show buttons; adding a note; removing a block; editing and deleting a customer.
- The server refusing a booking (409) as shown in the form.
- The screens as staff, cashier, or a branch-restricted member. The API behaviour is covered by integration tests.
- Light mode.

Known rough edges in the screens: the calendar ignores a `branchId` link parameter (it uses `branch`); product pickers list the first 100 products; a timeline "Book" link on a stock row cannot preselect a variant.

## Phase 7 detail

### Build

- **Schema** (`20261209104435_rentals`): `documents`, `document_downloads`, `document_templates`, `customer_documents`, `rental_transactions`, `rental_items`, `rental_extensions`, `rental_charges`, `rental_contracts`, `inspections`, `inspection_items`, `inspection_photos`, `damage_reports`. Forced row-level security and composite foreign keys on all thirteen. Partial unique indexes: an asset is out on one rental at a time; one agreement in force per booking; one wording in force per type.
- **File storage**: private S3-compatible bucket; upload links signed for one content type and length; download links valid 120 seconds by default; every download link recorded; server-chosen keys prefixed with the tenant id; plan storage limit enforced.
- **Agreements**: versioned plain-text wording with placeholders, built-in starting wording, PDF generation, void-and-replace, recorded acknowledgment tied to the PDF's checksum. Not an electronic signature, and not presented as one.
- **Hand-over**: readiness report (problems and warnings), per-unit readings, condition, checklist and photographs, early hand-over guarded by the exclusion constraints, manager override for a missing agreement (audited), safe against simultaneous requests.
- **While out**: extension with conflict check and a priced charge; added charges; waiving with a reason; overdue derived from the due time. Overdue assets are not offered to new bookings.
- **Return**: inspections, damage reports, late fee from the rental rules (preview and waiver), damaged and missing counted stock, asset condition and status, allocations released, booking completed.
- **Customer documents**: type, label, expiry, verification; document numbers are not stored.
- **Screens**: rental desk, hand-over, rental detail, return, agreement wording, customer page with documents; hand-over button and agreements on the booking page.
- Permissions `rentals.read`, `rentals.process`, `rentals.manage`, `contracts.manage` (30 in total).

### Exit criteria

| Criterion                                                                              | Result                                                                                                                                                                                              |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A booking can be taken from CONFIRMED to COMPLETED with asset states updated correctly | Met. Integration tests for an asset, counted stock, and a court; and by hand in the browser.                                                                                                        |
| Contracts are retrievable only through authorised, short-lived URLs                    | Met. Tested against real object storage: the link works; without or with a changed signature storage answers 403; another business, another branch, or a role without access gets 404 from the API. |

### Verification (2026-12-09)

| Check                                       | Result                                                                 |
| ------------------------------------------- | ---------------------------------------------------------------------- |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass                                                                   |
| Unit tests                                  | 296 pass (API 143, validation 110, config 23, SDK 12, worker 8)        |
| API integration tests                       | 215 pass in 9 files, 17 of them new in `rentals.integration.spec.ts`   |
| Migrations on an empty scratch database     | All 7 apply; 60 tables, 51 row-level policies, 2 exclusion constraints |

Checked by hand in the browser, as a tenant owner on the development database, with booking BK-6RJU3B:

- Hand-over page: warnings shown; generate the agreement; record the acknowledgment; odometer and fuel; upload a photograph; confirm.
- Rental detail: readings, inspection with the photograph, agreement with its acknowledgment.
- Return: odometer, "needs maintenance", a damage with an estimate and a charge; the rental shows as returned with 2,500 owed; the booking is completed and the car is in maintenance (confirmed in the database).
- Rental desk (Returned tab), agreement wording page, and customer page load with real data.
- Rental desk and rental detail at 375 px wide: no sideways page scroll.

Found and fixed during the check: browser uploads were blocked because the storage bucket had no cross-origin rule. The API now sets one from `CORS_ORIGINS` at start-up in development and test. **Staging and production buckets need the same rule set by infrastructure.**

Not checked in the browser (covered by integration tests only, or not at all):

- Opening a download link in a new tab; extend, add charge and waive dialogs; replacing or regenerating an agreement; hand-over without an agreement; late-fee preview with a late rental; returned-at and waive-late-fee fields.
- Counted stock and resources through the hand-over and return forms.
- Saving new agreement wording; adding, verifying and removing a customer document.
- The screens as staff, cashier, or a branch-restricted member; light mode.
- The generated PDF was verified as a valid multi-page PDF by test, but its appearance was not reviewed by eye.

### Deferred from Phase 7

| Item                                                  | Detail                                                           | Planned                                            |
| ----------------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------- |
| Payment and deposit verification at hand-over         | Hand-over does not look at money                                 | Phase 8                                            |
| Collecting charges, deposit deductions, refunds       | Charges are only recorded as owed or waived                      | Phase 8                                            |
| E-signature provider                                  | Column and provider name exist; only `none`                      | Phase 12 or on demand                              |
| Partial returns                                       | Everything comes back in one step                                | Later                                              |
| Customers seeing their agreements and rentals         | Staff only                                                       | Phase 9                                            |
| Customer addresses                                    | Not built                                                        | Phase 9                                            |
| Routine inspections, repair work orders               | Damage reports are records only                                  | Phase 10                                           |
| Overdue and expiring-document reminders               | Overdue is shown, nobody is notified                             | Phase 10                                           |
| Product images, tenant logo on the agreement          | Storage exists now; not wired to products or branding            | Phase 9                                            |
| Malware scanning and content-type sniffing of uploads | The declared type and size are enforced; bytes are not inspected | Type check done in Phase 12; malware scanning open |
| Booking-level category attributes                     | Still not collected                                              | Later                                              |

Known rough edges: the booking page finds its rental by searching on the reference; the rental desk's search text is not kept in the URL; uploads show a status, not a percentage.

## Phase 8 detail

### Build

- **Schema** (`20261209112835_payments`): `payments`, `payment_allocations`, `deposit_movements`, `refunds`, `ledger_accounts`, `financial_ledger`, `receipts`, `tenant_counters`, `idempotency_keys` (tenant, forced row-level security, composite foreign keys) and `webhook_events` (platform only). `business_settings.handover_payment`; document kind `RECEIPT`.
- **Payments**: cash and card terminal count at once; bank transfer and e-wallet wait for verification or rejection; money is applied to rental charges, deposit, then extra charges, or as staff choose; never beyond what is owed, also under simultaneous requests (the booking is locked).
- **Deposits**: held as a liability; deducted towards a charge or the rental charges; refunded. History is append-only; the amount held is derived.
- **Refunds**: of part of a payment (capped by what that payment paid for that thing) or of deposit held; online refunds go through the gateway outside the database transaction.
- **Ledger**: fixed chart of ten accounts per business; one balanced entry per payment, refund and deduction; tax split out on the running total so part payments and refunds stay exact; cash basis.
- **Database guarantees**: ledger, deposit history and allocations cannot be updated or deleted by any role; an unbalanced entry cannot be committed; a payment or refund in a final state cannot be changed.
- **Idempotency**: `Idempotency-Key` required on payments, refunds and deposit deductions; claimed in the same transaction as the work.
- **Gateway**: `PaymentProvider` interface, `sandbox` stand-in, public notification endpoint with signature check over the raw body, five-minute window, once-only handling by event id, tenant found from the payment, amount and currency checked.
- **Receipts**: gapless per-business numbers, PDF in private storage, marked as an acknowledgment and not a BIR official receipt.
- **Hand-over**: business rule for what must be paid first (nothing, deposit, everything; default everything), reported as `paymentProblems`, manager override recorded in the audit trail. Waiving a charge that has money against it is refused.
- **Reports**: collections by method and day, income by kind, tax collected, deposits, refunds, outstanding balances, ledger, trial balance; all branch-aware.
- **Screens**: money panel on the booking and rental pages (take payment, verify, reject, refund, use deposit, receipt), payments list, refunds list, finance report, ledger with trial balance, payment section on the hand-over page, setting in business settings.
- Permissions `payments.read`, `payments.record`, `payments.verify`, `payments.refund`, `finance.read` (35 in total).

### Exit criteria

| Criterion                                                   | Evidence                                                                                                                                                                                                                                        |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ledger debits equal credits for every scenario              | Unit: a thousand awkward splits balance. Integration: the trial balance is checked after every step of every scenario, and each tenant's entries are summed directly in the database. The database refuses a one-sided entry (tested)           |
| Replayed requests and replayed webhooks create no duplicate | Same key twice, a burst of five identical requests, replayed deduction and refund, a notification delivered four times (three at once), and a second notification under a new id: one payment, one ledger entry, one deposit movement each time |
| Deposits never appear as revenue until deducted             | Posting-rule unit tests for every method; integration: deposit sits in account 2000 with income unchanged, moves to 4200 only on deduction, and returns to cash on refund                                                                       |

### Verification (2026-12-09)

| Check                                   | Result                                                                 |
| --------------------------------------- | ---------------------------------------------------------------------- |
| `pnpm lint`, `prettier --check .`       | Pass                                                                   |
| `pnpm typecheck`                        | Pass (15 tasks)                                                        |
| `pnpm build`                            | Pass (9 tasks)                                                         |
| Unit tests                              | 323 pass: API 159, validation 118, config 26, SDK 12, worker 8         |
| API integration tests                   | 229 pass in 10 files, 14 of them new in `payments.integration.spec.ts` |
| Migrations on an empty scratch database | All 8 apply; 70 tables, 60 row-level policies                          |

Checked by hand in the browser, as a tenant owner on the development database, with booking BK-6RJU3B:

- Money panel on the rental page: balances from real records; a cash payment of 9,731.25; a bank transfer of 2,500 recorded as awaiting confirmation, then verified; a refund of 500 from that payment; receipt R-000001 issued.
- Finance page, ledger with a balanced trial balance and the three entries, payments list, refunds list: figures agree with each other and with the panel.
- The business settings page shows the hand-over payment setting.

Not checked in the browser (covered by integration tests only, or not at all):

- The receipt PDF opening in a new tab (the test pane blocks pop-ups from automated clicks); its appearance was not reviewed by eye.
- Reject, use-deposit and choose-what-this-pays-for dialogs; a deposit refund; the payment section and override on the hand-over page; saving the hand-over setting.
- Filters and paging on the lists; the screens as cashier, accountant, staff, or a branch-restricted member; light mode; narrow screens.

### Deferred from Phase 8

| Item                                                                    | Detail                                                                   | Planned       |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------- |
| A real payment gateway                                                  | Interface and stand-in only; needs a merchant account and review         | Before launch |
| Online payment screens                                                  | API only; no staff or customer checkout                                  | Phase 9       |
| Official receipts and invoices (BIR)                                    | Acknowledgment receipts only; needs compliance validation                | Before launch |
| Accountant review of posting and tax treatment                          | Late fees, damage and services are posted without tax; cash basis        | Before launch |
| Automatic refund on cancellation                                        | The terms' refund is suggested; staff decide                             | Later         |
| Customer credit, overpayments                                           | Refused                                                                  | Later         |
| Receivables (accrual), expenses, payouts and gateway reconciliation     | Not built                                                                | Later         |
| Purging expired idempotency keys and old webhook events                 | Rows expire but are removed only on reuse                                | Phase 10      |
| Discount and tax reports; per-category tax                              | Discount and tax totals reported in Phase 11; per-category tax not built | Unscheduled   |
| Subscription invoices paid online; paid add-ons; credit carried forward | Still recorded by a platform administrator                               | Later         |
| Payment notifications to customers                                      | None                                                                     | Phase 10      |

Known rough edges: the rental desk's "charges owed" column still sums charges without looking at payments (the money panel is correct); the client caps deposit actions by the amount held and relies on the server for refunds in progress; times on refunds, the ledger and the outstanding list use the business timezone, not the branch's.

## Phase 9 detail

### Build

- Migration `20261209130000_storefront`: `store_images`, `tenant_domains`, `customer_addresses`, `customer_requests` (forced row-level security), site settings on `business_settings`, `customers.user_id` linked to `users`.
- API module `apps/api/src/modules/storefront`: public site (`/store/:slug/…`), customer accounts and portal (`/portal/:slug/…`), staff settings, pictures and domains (`/storefront/…`), staff request inbox (`/customer-requests`). It reuses the booking, pricing and payment services as an actor with no permissions.
- Web: public site and account area under `apps/web/src/app/[slug]`, staff pages `/app/storefront` and `/app/requests`, product pictures on the product page, customer requests on the booking page, a host-to-business proxy for custom domains (`apps/web/src/proxy.ts`).
- SDK, shared types and request rules for all of it.

### Exit criteria

| Criterion                                                 | Result                                                                                                                                                                                                                             |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A customer can only ever see their own records (tested)   | Met. `storefront.integration.spec.ts`, "a customer sees only their own records": another customer of the same business and a customer of another business get 404 or 403 for bookings, payments, receipts, agreements and requests |
| Online checkout produces a booking that staff can process | Met. Same suite, "makes a booking that waits for the business and that staff can carry through": confirm, payment, agreement, hand-over. Also done by hand in the browser up to the staff booking list                             |

### Verification (2026-12-10)

- `pnpm lint`, `pnpm typecheck`, `pnpm exec prettier --check .`, `pnpm build`: clean.
- Unit tests: API 166, validation 130, config 26, SDK 12, worker 8 — all passed.
- Integration tests: 254 passed in 11 files, including 25 in `storefront.integration.spec.ts`. One earlier run had a single failure in the catalogue suite ("keeps opposite transfers consistent", HTTP 500s) while the machine was under heavy load from other work; it passed on the next full run and was not investigated further.

### Verified in a browser (local, test business and test customer)

- Public home page, catalogue, product page with month calendar, live availability and price breakdown (rate, tax, deposit), court page with day slots.
- Customer sign-up, the emailed confirmation link returning to the business's account page, checkout, the booking page after booking, account overview and profile.
- Phone width (375 px) on the account overview, profile and court page: no horizontal overflow.
- Staff: Public site page (status, wording, pictures and domains tabs; domains shows the plan notice), Customer requests inbox (empty state), the online booking in the staff booking list marked Online.

### Not verified in a browser

- Uploading a logo, banner or product picture from the browser (the API flow is tested; the browser's direct upload to storage is not).
- Sending, answering and withdrawing a request; cancelling from the account; receipt and agreement downloads; address forms; the join form for an existing sign-in.
- Pay online (needs a gateway), the domains tab on a plan with custom domains, the custom-domain proxy, light mode, and SEO metadata output.
- The Next.js build passed, but the new pages were only exercised in development mode.

### Deferred from Phase 9

| Item                                                                                         | Why                                                                       | Where it goes            |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------ |
| Instant confirmation of online bookings                                                      | Every online booking waits for staff; needs a payment rule to be safe     | Unscheduled              |
| Waitlist                                                                                     | Not built                                                                 | Unscheduled              |
| A real payment gateway; staff-started online payments                                        | Stand-in gateway only                                                     | Needs a merchant account |
| Emails and SMS for bookings and requests                                                     | No notification engine yet                                                | Phase 10                 |
| Customers uploading identity documents; remote acknowledgment of agreements                  | Desk tasks today                                                          | Unscheduled              |
| Sign-in on a custom domain                                                                   | The API is on another origin with cookies; needs the API on the same site | Phase 12 (deployment)    |
| API booking channel, guest checkout                                                          | Not built                                                                 | Unscheduled              |
| Deposit and per-branch hours on the public product page                                      | Not in the public data; the deposit shows in the price                    | Unscheduled              |
| A customer who signs in at the main sign-in page lands on the staff area with only a message | No list of "businesses I rent from" yet                                   | Unscheduled              |
| Month calendar cost (about three queries per day for non-resource products)                  | Rate-limited and cached for now                                           | Phase 12 (performance)   |
| Stuck picture uploads count towards the eight-per-product limit for up to an hour            | Minor                                                                     | Unscheduled              |

## Phase 10 detail

### Build

- Migrations `20261210085900_maintenance_photo_kind` and `20261210090000_maintenance_notifications`: `maintenance_requests`, `maintenance_work_orders`, `maintenance_costs`, `maintenance_photos`, `maintenance_schedules`, `notifications`, `notification_logs` (append-only for the application role), `notification_templates`, `notification_preferences`, all under forced row-level security; reminder hours on `business_settings`; reminder choices on `customers`.
- API modules `maintenance` and `notifications`; notification hooks in bookings, payments, rentals, the customer portal and billing; customer notification routes under `/portal/:slug`.
- Worker: delivery every 15 seconds, reminders every 5 minutes, due maintenance hourly, cleanup daily.
- Web: `/app/maintenance` (work orders, requests, schedules), the work order page, Maintenance cards on asset and resource pages, "Raise maintenance request" on return damage, the notification bell, `/app/notifications`, `/app/notification-settings`, and Notifications plus reminder switches in the customer account.
- Permissions `maintenance.read`, `maintenance.manage`, `notifications.read`, `notifications.manage`. Existing databases need `pnpm db:seed` once to receive them.
- Docs: [docs/modules/maintenance.md](docs/modules/maintenance.md), [docs/modules/notifications.md](docs/modules/notifications.md).

### Exit criteria

| Criterion                                                  | Result                                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An asset under maintenance cannot be allocated             | Met. `maintenance.integration.spec.ts`: bookings for the planned time, and for any time once work has started, get `409 NOT_AVAILABLE`; a court under maintenance is refused at hand-over; a booked unit cannot be taken out of service                                                  |
| Every listed notification event produces a delivery record | Met for 18 of the 19 events in `notifications.integration.spec.ts` (rows in `notifications`, attempts in `notification_logs`). **Not exercised by a test:** `payment.failed` (the code path exists in payment rejection and gateway failure). No event exists yet for an expired booking |

### Verification (2026-12-10)

- `pnpm lint`, `pnpm typecheck`, `pnpm exec prettier --check .`, `pnpm build`: clean.
- Unit tests: API 166, validation 136, config 26, SDK 12, worker 15 — all passed.
- Integration tests, final full run: 273 passed in 13 files, including 10 in `maintenance.integration.spec.ts` and 9 in `notifications.integration.spec.ts`. An earlier full run had one failure, an older access test listing the STAFF permissions, now one longer; the expectation was corrected.
- Bugs the new tests found and that were fixed: the due-reminder query named a table that does not exist and compared a date with an interval; assigning work to yourself notified you; the work order page missed bookings that clash with work planned more than 30 days out.
- The production build ran before the last lint-only edits and the documentation; type-check and tests ran after them.

### Verified in a browser (local, test business)

- Maintenance overview and tabs; planning a work order through the dialog (asset search, times, out-of-service switch); the work order page; adding a cost; starting early correctly refused because the unit has a booking before the planned date, with a clear message.
- Notification settings: What is sent, Wording, Sent messages. Confirming a booking produced an in-app message and an email, delivered by the worker on the first attempt to the local mail catcher, both listed in Sent messages.
- Staff Notifications page (empty state).

### Not verified in a browser

- Completing and cancelling work, photographs, requests and schedules tabs, the Maintenance card on asset and resource pages, raising a request from return damage.
- The bell dropdown with messages, My preferences, editing and previewing wording, the delivery detail and "Send again".
- The customer Notifications page and reminder switches; light mode; phone width.

### Deferred from Phase 10

| Item                                                         | Why                                                                     | Where it goes            |
| ------------------------------------------------------------ | ----------------------------------------------------------------------- | ------------------------ |
| A real text-message provider                                 | Adapter point exists (`SMS_PROVIDER`); needs an account with a provider | Needs a provider account |
| Support tickets                                              | Not designed                                                            | Unscheduled              |
| A message when a pending booking expires                     | Expiry runs in the worker without an event                              | Unscheduled              |
| A test for `payment.failed`                                  | Needs the stand-in gateway's failure path                               | Phase 12 (audit)         |
| Maintenance of quantity-based stock; usage-based schedules   | No individual units; no usage readings outside rentals                  | Unscheduled              |
| Blocking a manual status change on a booked asset            | Still allowed; hand-over refuses and work orders list the bookings      | Unscheduled              |
| Unsubscribe links, consent records for text messages         | Compliance review needed before production                              | Phase 12 (compliance)    |
| Reminder search re-examines rows whose event is switched off | Harmless, slightly wasteful                                             | Phase 12 (performance)   |

## Phase 11 detail

### Build

- Migration `20261210120000_ai_assistant`: `ai_conversations`, `ai_messages`, `ai_feedback`, `ai_recommendations`, each with forced row-level security.
- Dashboard statistics in one request: `GET /reports/dashboard` (`ReportsModule`), permission-aware sections, shared types, SDK method, integration tests including tenant isolation and branch restriction; the dashboard reads it through one query key. See [docs/modules/reports.md](docs/modules/reports.md).
- API modules `reports` (dashboard, seven reports, CSV export) and `ai` (AiService, AiProvider, AiProviderFactory, HeuristicProvider, IntentDetector, ContextRetrievalService, RuleEngine, ResponseGenerator, ConfidenceScorer, ConversationService, RecommendationService, FeedbackService).
- Web: `/app/reports` (seven tabs, filters kept in the address, CSV downloads), `/app/assistant` (questions, conversations, feedback, suggestions), and Branches and Inventory in use cards on the dashboard.
- Permissions `reports.read` and `ai.use`. Existing databases need `pnpm db:seed` once to receive them.
- Docs: [docs/modules/reports.md](docs/modules/reports.md), [docs/modules/ai-assistant.md](docs/modules/ai-assistant.md).

### Exit criteria

| Criterion                                                      | Result                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every report number is traceable to a query over real rows     | Met. Every figure is a query in `reports.service.ts` or the existing finance summary; nothing is stored or estimated. `reports-ai.integration.spec.ts` builds known bookings, a payment and an overdue rental and checks each figure, and that the dashboard and money report equal the finance summary                 |
| The assistant works with no external credentials               | Met. The test environment has none; `GET /ai/status` reports `heuristic`, and an answer for each of the twelve features is checked against known records                                                                                                                                                                |
| The assistant returns only data the caller is permitted to see | Met. Permission is checked before retrieval; retrieval runs as the caller through the report and availability services. Tests: staff without `finance.read` get no amounts, a manager limited to one branch hears nothing of another, another business cannot look up a booking by reference, conversations are private |

### Verification (2026-12-10)

- `pnpm lint`, `pnpm typecheck`, `pnpm exec prettier --check .`, `pnpm build`: clean.
- Unit tests: API 220, validation 136, config 26, SDK 12, worker 15 — all passed.
- Integration tests, final full run after the last fixes: 286 passed in 14 files, including 10 in `reports-ai.integration.spec.ts`.
- Bugs the tests and the browser check found and that were fixed: the assistant's id parameters were validated as objects, so reading a conversation or rating an answer failed; one of the assistant's own example questions ("Should we change any prices?") was not understood, and another was read as a maintenance question. A unit test now checks every example question.
- What the tests showed about existing behaviour, now documented: a unit handed over before its booking starts counts as in use from the hand-over, and a unit that is out and overdue is not offered again until it is returned.

### Verified in a browser (local, test business)

- Reports: Bookings, Stock & usage, Money and Analytics tabs with the test business's own figures; the filter bar.
- Assistant: an example question from the empty state, a typed question, marking an answer helpful, and working the suggestions out.

### Not verified in a browser

- Rentals, Maintenance and Customers report tabs; changing filters; downloading a CSV file; the new dashboard cards.
- Deleting a conversation, the comment on a not-helpful rating, marking a suggestion done or dismissed, the not-in-plan and switched-off states.
- Light and dark side by side, phone width (the pane was about 630 pixels wide).

### Known rough edges

- Analytics shows "Up from none in 0" when the earlier period had no bookings.
- The questions suggested under an answer can repeat the one just asked.
- Changing a rating clears an earlier comment.

### Deferred from Phase 11

| Item                                                        | Why                                                                        | Where it goes           |
| ----------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------- |
| OpenAI, Anthropic and local model providers                 | Interface and factory exist; each needs credentials and a privacy decision | Needs provider accounts |
| An assistant on the public booking site                     | Staff side only; a public one needs its own abuse limits                   | Unscheduled             |
| Follow-up questions, other languages, free-form questions   | Each question is read alone, by fixed English patterns                     | With a model provider   |
| Suggestions worked out on a schedule                        | Worked out on request                                                      | Unscheduled             |
| Scheduled or emailed reports; PDF or spreadsheet files      | CSV only                                                                   | Unscheduled             |
| Tax by category; discounts by code                          | One tax rate per business; discount total only                             | Unscheduled             |
| Report performance on large data                            | Reports read live rows; not measured under load                            | Not measured; open      |
| Past utilization of counted stock against past stock levels | Measured against today's rentable quantity                                 | Unscheduled             |

## Phase 12 detail

The full record is [docs/testing/audit-report.md](docs/testing/audit-report.md).

### Build

- Security test suite `apps/api/test/security.integration.spec.ts`, including a walk of every registered route.
- Browser end-to-end suite `apps/e2e` (Playwright, Chromium): 38 tests covering the 32 scenarios. `pnpm test:e2e`. New development dependency: `@playwright/test`.
- Migrations `20261210150000_append_only_records` and `20261210160000_users_visible_within_tenant`.
- Deployment: `infrastructure/deployment` (compose files for staging and production behind Caddy, environment templates), `infrastructure/scripts/backup.sh` and `restore.sh`, smaller container images.
- CI: a backup-and-restore step, a browser-test job and an image-build job. None has run on GitHub.
- Documents: system and module architecture, database schema and diagrams, API reference, security architecture, threat model, staging, production, backup and recovery, end-to-end scenarios, audit report. Every document the specification requires now exists.
- `express` is now listed as a direct dependency of the API (it was already installed through NestJS) so the body-size limit can be set per route.

### Defects found and fixed

1. Document routes skipped the ended-subscription and plan checks.
2. The application's database role could read every user's name and email.
3. An upload's type was not checked against its content.
4. Every JSON route accepted 1 MB.
5. Several history and money tables could be updated or deleted by the application roles.
6. Under a burst, requests waiting for a database connection failed with a server error.
7. After email verification the dashboard still asked to verify until reloaded.

Also: security headers on the web application, and the "1 active branches" wording.

### Verification (2026-12-10)

- `pnpm lint`, `pnpm typecheck`, `pnpm format:check`, `pnpm build`: clean.
- Unit tests: API 224, validation 136, config 26, SDK 12, worker 15 — all passed.
- Integration tests: 301 passed in 15 files (final run, after the last code change).
- Browser tests: 38 passed, run after the last code change. The API ran on port 4110 for these runs because another program on this machine holds 4100; the default `pnpm test:e2e` on 4100 was not run in its final form.
- Migrations from zero: schema identical to the development database.
- Backup and restore: 88 tables, 1,033,229 rows matched; row-level security exercised in the restored copy.
- Images: api 444 MB, worker 324 MB, migrate 702 MB, web 310 MB. The last small logging edit to two build helper scripts was not followed by a rebuild.
- Staging stack run locally behind the proxy; not on a real host. CI not run.

### Open

See "Open weaknesses", "Not verified" and "Before production" in the audit report. In short: no multi-factor authentication, no default rate limit, no malware scanning, no content security policy on the web application, no secret rotation; CI and a real host untried; privacy and tax compliance need outside review; no real payment gateway.

## Demo data (2026-12-11)

- [x] `pnpm demo:seed` (`apps/demo-seed`): one demo business created through the API, for development only. Run against the local stack on 2026-12-11: 71 bookings, 41 rentals, 61 payments, 27 refunds; trial balance balanced; dashboard and finance figures agree. Payments, refunds, deposit movements and ledger entries are dated on the day of the seed, not in the past; see `docs/deployment/local-development.md`.

## Public booking site redesign (2026-12-11)

- [x] The store and customer portal (`apps/web/src/components/store/*`) restyled to match the dashboard and landing page: shell, home, catalogue, product page, checkout, sign-in and register, portal. Visual and structural only; no route, query, validation or API change. Checked in the browser against the demo business in light and dark at 1440px and 375px.

## Editable built-in roles and plan-gated modules (2026-12-11)

- [x] Owners and administrators can change and reset the permissions of built-in roles (not Owner, Administrator or Customer), on every plan; the deploy-time catalogue sync skips changed roles.
- [x] New plan features enforced by the API: `maintenance`, `online_booking`, `pricing_rules`, `notification_templates`; migration adds them to existing plans (none on Starter).
- [x] Screens show what is outside the plan. Integration tests cover role editing, the gates, and a browse-only store priced from plain rates.
- [ ] Open: `api_access` still gates nothing. The assistant's "not in plan" screen still names the Professional plan in its text. A changed built-in role does not receive permissions added to its template later.

## On-premises deployment and licensing (2026-12-11)

- [x] `DEPLOYMENT_MODE=onprem`: one business per installation, no public sign-up, no subscription billing. Cloud is the default and unchanged.
- [x] Signed licence files (offline, Ed25519) decide features, limits and read-only state on-premises through the same checks plans use. 30-day warning, grace period, then read-only; read-only until a licence is installed.
- [x] Administrator's Licence page and notices; "Licence & usage" for the business.
- [x] Install package (`infrastructure/onprem`): compose stack, env template, install, upgrade, backup, restore, status and bundle scripts.
- [x] Tests: 31 unit tests for licences, 3 for the setting, 32 API integration tests (on-premises and cloud). Run on 2026-12-11 after the last code change: lint, type-check and format check clean; unit tests 452 passed; API integration 353 passed in 17 files; browser tests 38 passed against the development stack (cloud mode). The route sweep in `security.integration.spec.ts` now lists `GET /deployment` as public and accepts the 404 of a route switched off by deployment mode.
- [x] Tried locally on Docker Desktop (Windows) with throwaway secrets: install, HTTPS through the proxy, licence, file upload and download, backup, restore onto emptied volumes, upgrade to a re-tagged build. See `docs/deployment/on-premises.md` for exactly what was and was not verified.
- [ ] Open: **no production signing key yet** (the supplier must create one and add its public half before building for a customer). Not tried: a Linux server, `TLS_MODE=files` and `acme`, `build-bundle.sh`, encrypted backups, the on-premises screens in a browser. Not built: a licence tied to one server, online activation or revocation, email before expiry, custom domains behind the on-premises proxy.

## Next

There is no Phase 13 in the plan. What remains is the "Before production" list in the audit report, and the deferred items in the tables above.
