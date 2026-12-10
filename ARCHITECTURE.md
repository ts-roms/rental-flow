# RentFlow — Architecture

## 1. Style

A **domain-oriented modular monolith** deployed as three processes that share one codebase and one database:

| Process | Package       | Responsibility                                                                                                                       |
| ------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| API     | `apps/api`    | NestJS REST API under `/api/v1`, Swagger at `/api/docs`                                                                              |
| Worker  | `apps/worker` | Plain Node process running BullMQ consumers: notifications, booking-hold expiry, reminders, subscription renewals, report generation |
| Web     | `apps/web`    | Next.js App Router serving all three experiences                                                                                     |

Microservices are explicitly out of scope. Module boundaries are enforced by lint rules and by NestJS module exports so that a module could be extracted later if load ever justifies it.

## 2. Monorepo layout

```
rentflow/
  apps/
    api/        NestJS API
    worker/     BullMQ worker (plain Node process)
    web/        Next.js
  packages/
    config/     Shared tsconfig and ESLint presets, environment schema
    types/      Framework-free domain types and enums
    validation/ Zod schemas shared by web and api
    ui/         shadcn/ui-based component library
    sdk/        Typed API client used by web
    database/   Prisma schema, migrations, generated client (shared by api and worker)
  infrastructure/
    docker/     Dockerfiles, compose files, init SQL
    deployment/ Staging and production manifests
    scripts/    Backup, restore, maintenance (Node scripts, cross-platform)
  docs/
```

Tooling: pnpm workspaces and Turborepo. One lockfile, one TypeScript version, one ESLint configuration.

Dependency direction (enforced): `apps/*` → `packages/*`; `packages/types` depends on nothing; `packages/validation` → `types`; `sdk` → `types`, `validation`; `ui` → nothing domain-specific. Packages never import from apps.

## 3. Backend layering

Each module under `apps/api/src/modules/<name>/` follows the same shape:

```
<name>.module.ts
http/            controllers, request/response DTO mapping       (no business logic)
application/     use-case services, one public method per use case, owns the transaction
domain/          pure rules, state machines, calculators          (no Prisma, no HTTP)
infrastructure/  repositories (Prisma), external adapters
```

Rules:

- Controllers parse, authorise, delegate, and map. Nothing else.
- Application services open the transaction and coordinate repositories and domain services.
- Domain services are pure and unit-testable without a database (pricing engine, booking state machine, late-fee calculator, deposit settlement).
- A module talks to another module only through that module's exported application service, never through its repositories or tables.
- Cross-module side effects (notifications, audit, usage counters) go through an in-process domain event bus, with a transactional outbox table for anything that must survive a crash.

### Shared kernel (`apps/api/src/common/`)

Configuration, Prisma service, request context (AsyncLocalStorage), guards, pipes, exception filter, response envelope, pagination, money helpers, idempotency, logging.

### Module dependency order

```
Auth, Users, Tenants, Roles, Permissions, Audit            (foundation)
  └─ Branches, Subscriptions, Billing, PlatformAdmin
      └─ Categories, Products, Assets, Inventory, Resources
          └─ Pricing
              └─ Availability
                  └─ Bookings
                      └─ Rentals, Contracts, Inspections
                          └─ Payments, Deposits, Refunds
                              └─ Maintenance, Notifications, Documents
                                  └─ Reports, Ai
```

Lower layers never import higher layers. Where a lower layer needs to react to a higher one (for example Assets reacting to a completed rental), it subscribes to a domain event.

## 4. Multi-tenancy

**Model: shared database, shared schema, `tenant_id` on every tenant-owned row.**

Chosen over schema-per-tenant because migrations stay a single operation, connection pooling stays simple, and cross-tenant platform reporting is straightforward. The isolation weakness of this model is addressed with three independent layers:

1. **Trusted tenant context.** The tenant is resolved from the authenticated session (staff, customers) or from validated public routing (slug or verified custom domain for the public site). A tenant ID in a request body, query, or header is never used for authorisation. The resolved context lives in AsyncLocalStorage.
2. **Tenant-scoped data access.** Repositories reach tenant tables only through `TenantDb.run()`, which opens a transaction, sets `app.tenant_id` from the authenticated session (transaction-local), and refuses to run without one. Repositories also filter by `tenantId` explicitly; row-level security is the layer that holds if a query forgets. Identity and platform code use a separate, explicitly named `PlatformPrismaService`. (Revised in Phase 2: the original plan had the client inject `tenant_id` automatically; explicit filters plus RLS proved simpler to reason about and test.)
3. **PostgreSQL Row-Level Security.** Every tenant-owned table has `ENABLE` and `FORCE ROW LEVEL SECURITY` with a policy on `tenant_id = current_setting('app.tenant_id')::uuid`. The API connects as a non-owner role; each transaction runs `SET LOCAL app.tenant_id`. A bug in layer 2 therefore returns zero rows instead of another tenant's data.

Additionally, child tables reference parents with composite foreign keys `(tenant_id, parent_id)` so a row can never point at another tenant's parent.

Database roles: `rentflow_migrator` (owns schema, runs migrations), `rentflow_app` (RLS enforced), `rentflow_platform` (`BYPASSRLS`, used only by platform-admin and worker maintenance paths).

## 5. Authentication and authorisation

- Passwords: Argon2id.
- Access token: JWT, 15 minutes, `httpOnly` `Secure` `SameSite=Lax` cookie.
- Refresh token: opaque random value, stored hashed in `sessions`, rotated on every use; reuse of a rotated token revokes the whole session family and writes a security event.
- CSRF: `SameSite` cookies plus a double-submit token on state-changing requests.
- Lockout, login history, device/session listing and revocation, optional TOTP MFA, email verification, invitations.
- Authorisation is **permission-based**. Roles (system and custom) are bundles of permissions such as `bookings.create`. Guards check permissions, never role names. Role assignments may be scoped to branches; a `BranchScope` guard restricts data to permitted branches.
- Subscription entitlements are a separate guard (`@RequiresFeature`, `@EnforcesLimit`) evaluated on the server from the tenant's active plan.

## 6. Booking integrity

Availability is enforced in the database, not the UI.

| Inventory model                  | Mechanism                                                                                                                                                  |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Serialized asset                 | `booking_allocations.period tstzrange` with `EXCLUDE USING gist (tenant_id WITH =, asset_id WITH =, period WITH &&) WHERE (active)`                        |
| Bookable resource (court, venue) | Same constraint keyed on `resource_id`; `resource_blocks` share the same exclusion space                                                                   |
| Quantity-based                   | Transaction locks the `inventory_balances` row with `SELECT … FOR UPDATE`, sums overlapping active allocations, rejects if the total would exceed capacity |

Buffers (preparation, cleaning, return) are folded into the stored `period`, so the constraint covers them. Booking holds are allocations with an expiry; a worker job releases expired holds. Losers of a race receive HTTP 409 with a stable error code. All times are stored in UTC; business-hour and day-boundary maths use the tenant's IANA timezone.

## 7. Money

- PostgreSQL `NUMERIC(14,2)` for amounts, `NUMERIC(9,6)` for rates. No floats anywhere.
- `decimal.js` in application code; a `Money` helper fixes rounding (half-up at the currency's minor unit).
- The pricing engine is a pure function: `(rules, period, items, customer, branch) → breakdown`. Confirmed bookings store the full breakdown as an immutable snapshot.
- `financial_ledger` is append-only double-entry. Corrections are reversing entries. Balances are derived from the ledger; cached totals are never the only source of truth.
- Deposits are recorded as a liability account, separate from revenue.
- Every payment-mutating endpoint requires an `Idempotency-Key`; webhook handlers verify signatures and deduplicate on provider event ID.

## 8. Frontend

One Next.js application with route groups:

| Group        | Path                                                        | Audience                      |
| ------------ | ----------------------------------------------------------- | ----------------------------- |
| `(platform)` | `/platform/*`                                               | SUPER_ADMIN                   |
| `(tenant)`   | `/app/*`                                                    | Tenant owner, admins, staff   |
| `(public)`   | `/[tenantSlug]/*` and custom domains via middleware rewrite | Public catalogue and checkout |
| `(portal)`   | `/[tenantSlug]/account/*`                                   | Customers                     |
| `(auth)`     | `/login`, `/register`, …                                    | Everyone                      |

- Server Components for data-heavy read pages; Client Components with TanStack Query for interactive tables, calendars, and forms.
- Forms: React Hook Form with the same Zod schemas the API validates against (`packages/validation`).
- `packages/sdk` is the only place that knows endpoint URLs.
- Navigation is built from the permissions and entitlements returned by `/auth/me`. The UI hides what the user cannot do; the API is what enforces it.
- Light and dark themes via CSS variables.

## 9. API conventions

- Base path `/api/v1`.
- Success: `{ "data": …, "meta": { … } }`. Lists add `meta.pagination { page, pageSize, total, totalPages }`.
- Error: `{ "error": { "code": "BOOKING_CONFLICT", "message": "…", "details": [ … ], "requestId": "…" } }`.
- Validation errors: HTTP 422 with field-level `details`.
- List endpoints accept `page`, `pageSize`, `sort`, `q`, and resource-specific filters.
- OpenAPI is generated from the Zod schemas so documentation cannot drift from validation.

## 10. Background processing

BullMQ queues on Redis: `notifications`, `booking-holds`, `reminders`, `billing`, `reports`, `documents`. Jobs carry `tenantId` and the worker establishes the same tenant context (and RLS setting) as an API request. Retries use exponential backoff; exhausted jobs go to a failed set and are logged with the notification's delivery record.

## 11. Storage and documents

S3-compatible storage (RustFS locally). Buckets are private. Object keys are prefixed with the tenant ID. Downloads use short-lived signed URLs issued only after a permission check, and each issue is recorded in download history. Uploads are validated for size, MIME type, and magic bytes.

## 12. AI assistant

`AiProvider` interface with a `HeuristicProvider` as the default and fallback. Pipeline: intent detection (patterns) → context retrieval (tenant-scoped queries executed with the caller's permissions) → rule engine and deterministic calculation → templated response → confidence score. Below the threshold it returns a fallback response. The assistant is read-only; any suggested action is a link into the normal, authorised UI flow.

## 13. Observability and operations

- Structured JSON logs (pino) with request ID, tenant ID, user ID.
- `/health/live` and `/health/ready` (database and Redis checks).
- Error monitoring behind an adapter (Sentry-compatible DSN, disabled when unset).
- Audit log for business actions; security events for authentication and authorisation anomalies.

## 14. Decisions requiring no approval but worth recording

| Decision                            | Alternative rejected | Why                                                               |
| ----------------------------------- | -------------------- | ----------------------------------------------------------------- |
| Zod as the single validation source | class-validator DTOs | One schema shared by web and api; no duplicated rules             |
| Vitest everywhere                   | Jest for api         | One runner and one configuration style                            |
| Prisma 7 stable                     | Prisma 8 RC          | No release candidates under financial data                        |
| TypeScript 6.0                      | TypeScript 7         | NestJS CLI, Swagger, and typescript-eslint do not yet support 7   |
| One Next.js app                     | Three apps           | Shared auth, UI, and SDK; route groups give sufficient separation |
