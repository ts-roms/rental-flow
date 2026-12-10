# System architecture

What runs, how a request travels through it, and where the trust boundaries are. This describes the code as it is on 2026-12-10. The earlier design is in [ARCHITECTURE.md](../../ARCHITECTURE.md); where the two differ, this document says so in [Differences from the original design](#differences-from-the-original-design).

Related: [module architecture](module-architecture.md), [multi-tenancy](multi-tenancy.md), [security architecture](../security/security-architecture.md), [database schema](../database/database-schema.md).

## The running pieces

RentFlow is a modular monolith in one pnpm workspace, deployed as three processes that share one PostgreSQL database.

| Piece          | Code                          | What it is                                                                                                                                                                          |
| -------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web            | `apps/web`                    | One Next.js App Router application serving staff screens (`/app`), platform administration (`/admin`), sign-in pages, and each business's public site and customer area (`/[slug]`) |
| API            | `apps/api`                    | NestJS REST API under `/api/v1`. The only process that serves business requests                                                                                                     |
| Worker         | `apps/worker`                 | A plain Node process running BullMQ workers and repeating jobs. No HTTP                                                                                                             |
| PostgreSQL     | `packages/database`           | One database, one schema, 87 tables. Tenant-owned tables are under forced row-level security                                                                                        |
| Redis          | —                             | BullMQ queues and the API's rate-limit counters. Nothing else is cached there                                                                                                       |
| Object storage | `apps/api/src/common/storage` | One private S3-compatible bucket (RustFS in local development) for agreements, receipts, photographs, customer documents and site pictures                                          |
| SMTP           | `apps/worker/src/processors`  | Outgoing email, sent only by the worker (Mailpit in local development)                                                                                                              |

Local infrastructure is `infrastructure/docker/docker-compose.yml` (PostgreSQL 18, Redis 8, RustFS, Mailpit). `infrastructure/docker/Dockerfile` builds `api`, `worker`, `web` and `migrate` images; the three runtime images run as the unprivileged `node` user. Staging and production deployment are described in the deployment documents, not here.

```mermaid
flowchart LR
  subgraph Internet
    Staff[Staff browser]
    Customer[Customer or visitor browser]
    Admin[Platform administrator browser]
    Gateway[Payment gateway]
    DNS[Public DNS]
  end

  subgraph RentFlow
    Web[Web: Next.js]
    API[API: NestJS /api/v1]
    Worker[Worker: BullMQ]
  end

  subgraph Data
    PG[(PostgreSQL)]
    Redis[(Redis)]
    S3[(Object storage, private bucket)]
  end

  SMTP[SMTP server]

  Staff -->|pages| Web
  Customer -->|pages, custom domains| Web
  Admin -->|pages| Web
  Staff -->|JSON, cookies, CSRF header| API
  Customer -->|JSON, cookies| API
  Admin -->|JSON, cookies| API
  Web -->|server-side reads: site metadata, domain lookup| API
  Gateway -->|signed notification| API

  API -->|rentflow_app: row-level security| PG
  API -->|rentflow_platform: identity, platform, public routing| PG
  API -->|rate limits, mail queue| Redis
  API -->|sign links, store generated PDFs| S3
  API -->|TXT lookup for domain verification| DNS
  Staff -->|upload and download with signed links| S3
  Customer -->|download and view with signed links| S3

  Worker -->|rentflow_platform| PG
  Worker -->|queues and schedules| Redis
  Worker --> SMTP
```

## How a request flows

### Staff request

1. The browser loads a page from the web app. Staff pages are client components that call the API directly at `NEXT_PUBLIC_API_URL` through the typed client in `packages/sdk`, with cookies (`credentials: 'include'`).
2. Express middleware in the API, in order (`apps/api/src/app.setup.ts`): JSON body parser (100 kB; 1 MB for the two CSV import routes), request context (request id, client IP, user agent, stored in `AsyncLocalStorage`), `helmet`, CORS, then the Origin check for state-changing requests.
3. `AuthGuard` verifies the access-token cookie, loads the session, user, membership, roles, permissions, plan features and branch restrictions from the database through `PrincipalService`, checks the CSRF header on state-changing requests, then checks permissions, subscription state and plan feature for the route.
4. `RateLimitGuard` applies any limit declared on the route, using Redis.
5. The controller validates input with Zod and calls an application service.
6. The service calls `TenantDb.run()`, which opens a transaction on the `rentflow_app` connection and sets `app.tenant_id` for that transaction. Every statement inside is limited to the business's rows by row-level security.
7. The response is wrapped in `{ data, meta }`; errors go through one exception filter. One structured access-log line is written per request.

Nothing about the caller is cached between requests: each authenticated request reads session and permissions again (three small queries, not yet cached).

### Public site and customer portal

- Public pages under `/[slug]` are rendered by the web app; the store layout and some pages read the API on the server for metadata. Catalogue, availability and quotes come from `GET/POST /store/:slug/...`, which need no session.
- The business is chosen by the slug in the path, in one place (`StoreAccess.resolve`), using the platform connection to read the tenant, and only for an active business whose site is switched on. The work then runs in that business's tenant transaction as an actor with no permissions.
- A customer signs in with the same accounts and cookies as staff (`/auth/login`, or `/store/:slug/register`). Portal routes (`/portal/:slug/...`) need a session and act only on the customer record linked to the session's user at that business.
- A custom domain reaches the web app with its own `Host` header. `apps/web/src/proxy.ts` asks the API which business a verified domain belongs to (`GET /store-domains/resolve`, cached for one minute per web process) and rewrites `/…` to `/<slug>/…`. An unverified domain gets `404`. Sign-in on a custom domain does not work yet, because the API is on another origin and its cookies are not sent.

### Platform administration

`/admin` pages call `/platform/*`. Every such route is marked `@PlatformAdminOnly()` and uses the platform database connection, which bypasses row-level security. A platform administrator is a `users.is_platform_admin` flag set by a command-line tool (`pnpm --filter @rentflow/api platform-admin`), not by any HTTP route.

### Files

Bytes do not pass through the API for uploads or downloads. The API creates a database row, chooses the object key (`<tenant id>/<kind>/<uuid>`), and returns a link signed for one content type and length; the browser `PUT`s to storage and then asks the API to confirm, which checks the stored size and that the first bytes match the declared type (`apps/api/src/common/storage/file-signature.ts`); a file that fails is deleted. Downloads are links signed for `STORAGE_URL_TTL_SECONDS` (default 120), issued after a permission check and recorded. PDFs the server generates (agreements, receipts) are written to storage by the API itself.

### Gateway notifications

`POST /api/v1/webhooks/payments/:provider` is public. The raw body is kept so the signature can be verified over the exact bytes; the event is recorded once by provider event id in `webhook_events` (platform table); the business is found from the payment the event names; settlement then runs in that business's tenant transaction. Only the `sandbox` stand-in provider exists.

## What is synchronous and what is queued

Almost everything is synchronous inside the API request and its database transaction: bookings and allocation, pricing, hand-over and return, payments, ledger posting, receipt and agreement PDFs, reports, the assistant, CSV import and export, and DNS verification of a domain.

The worker does the rest. It connects to PostgreSQL only as `rentflow_platform` (`apps/worker/src/main.ts`).

| Queue           | Job                    | Trigger                                 | What it does                                                                                                                        |
| --------------- | ---------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `mail`          | `send`                 | Added by the API and by the billing job | Sends one email over SMTP. 5 attempts, exponential backoff                                                                          |
| `notifications` | `dispatch`             | Every 15 seconds                        | Claims pending rows of `notifications` and delivers them (email, text message, in-app); records each attempt in `notification_logs` |
| `notifications` | `reminders`            | Every 5 minutes                         | Writes upcoming-rental, due and overdue reminders                                                                                   |
| `bookings`      | `expireHolds`          | Every minute                            | Moves expired pending bookings to `EXPIRED` and releases their allocations, across all businesses                                   |
| `billing`       | `cycle`                | Every hour                              | Renewals, past-due marking, expiry, cancellation; queues the owner emails                                                           |
| `maintenance`   | `raiseDue`             | Every hour                              | Raises work orders for preventive schedules that are coming due                                                                     |
| `system`        | `heartbeat`, `cleanup` | Every minute; every day                 | Liveness of scheduling; deletes expired idempotency keys, old webhook events and old delivery logs                                  |

Two things connect the API to the worker:

- **The `mail` queue**, for account emails (verification, password reset, invitations). If Redis is down the API logs and continues; the email is not sent.
- **The `notifications` table.** Business events are written as rows in the same transaction as the change that caused them (`Notifier`), and the worker polls for them. This is the only outbox-style mechanism; there is no separate event bus or outbox table.

The hold-expiry statement and the billing cycle logic live in `packages/database/src` so the API and the worker run the same code. The API also expires holds itself before it reads or writes availability, so correctness does not depend on the worker's timing.

## Trust boundaries

| Boundary                                | What crosses it                                                                                 | What is trusted                                                                                                                                                                                 |
| --------------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser → API                           | Cookies, CSRF header, JSON                                                                      | Only the signed access token and the session row it points to. Tenant, roles and permissions are never read from the request                                                                    |
| Browser → web app                       | Page requests, `Host` header                                                                    | Nothing. The web app holds no secrets for data access and has no database connection (an ESLint rule forbids importing `@rentflow/database`)                                                    |
| Public address → tenant                 | Slug in the path, or a custom domain                                                            | The slug selects which public site is shown and nothing else; a domain counts only while verified, the site is on and the plan includes it                                                      |
| API → PostgreSQL as `rentflow_app`      | Tenant-scoped SQL                                                                               | The database enforces isolation even if a query forgets its filter                                                                                                                              |
| API → PostgreSQL as `rentflow_platform` | Identity, registration, billing, platform administration, public routing, gateway notifications | This connection bypasses row-level security; correctness depends on the code that uses it. See [security architecture](../security/security-architecture.md)                                    |
| Worker → PostgreSQL                     | Cross-tenant maintenance jobs                                                                   | Same as above: the worker always bypasses row-level security                                                                                                                                    |
| Browser → object storage                | Signed `PUT` and `GET` links                                                                    | The signature, which fixes the key, and for uploads the content type and length. After upload the API compares the size and the leading bytes with the declared type; nothing scans for malware |
| Gateway → API                           | Signed notification                                                                             | The HMAC signature and a five-minute timestamp window; amount and currency are compared with the stored payment                                                                                 |
| API → DNS                               | TXT lookup for a domain a business entered                                                      | The system resolver's answer                                                                                                                                                                    |

## Database roles

Roles are created once per cluster by `infrastructure/docker/postgres/init-roles.sh` (or its equivalent on a managed database), not by migrations.

| Role                | Used by                                                                       | Privileges                                                                                                                                                                                                                                                                            |
| ------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rentflow_migrator` | `prisma migrate` only (`DATABASE_MIGRATION_URL`)                              | Owns the database and every object. Never used by a running process                                                                                                                                                                                                                   |
| `rentflow_app`      | API, through `PrismaService` and `TenantDb` (`DATABASE_URL`)                  | Not an owner, no `BYPASSRLS`. Row-level security applies. No rights on session, token, login-history, security-event, webhook or platform-settings tables; read of five `users` columns, limited by a policy to people connected to the current business; read-only on billing tables |
| `rentflow_platform` | API through `PlatformPrismaService`, and the worker (`DATABASE_PLATFORM_URL`) | `BYPASSRLS`. Cannot update or delete append-only history (revoked, and blocked by triggers for every role)                                                                                                                                                                            |

Details and the list of what each role cannot do: [tenant isolation](../security/tenant-isolation.md) and [database schema](../database/database-schema.md#grants).

## Configuration

Configuration is environment variables only, validated at start-up by Zod schemas in `packages/config/src/env.ts`. A process with a missing or invalid variable does not start, and the error lists variable names, never values. In development one `.env` at the workspace root serves every process; variables already set in the environment win. `.env.example` documents every variable.

| Group           | Variables                                                                                                                                                      | Notes                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Environment     | `NODE_ENV` (`development`, `test`, `staging`, `production`), `LOG_LEVEL`                                                                                       |                                                                                                      |
| Addresses       | `APP_URL`, `API_PORT`, `NEXT_PUBLIC_API_URL`, `CORS_ORIGINS`, `COOKIE_DOMAIN`, `TRUST_PROXY`                                                                   | `APP_URL` starting with `https://` makes cookies `Secure`. `TRUST_PROXY` is the number of proxy hops |
| Database        | `DATABASE_URL`, `DATABASE_PLATFORM_URL`, `DATABASE_MIGRATION_URL`                                                                                              | One per role                                                                                         |
| Redis           | `REDIS_URL`                                                                                                                                                    |                                                                                                      |
| Storage         | `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE`, `STORAGE_URL_TTL_SECONDS`, `STORAGE_MAX_UPLOAD_MB` | The API creates the bucket and its cross-origin rule only in development and test                    |
| Sessions        | `JWT_ACCESS_SECRET`, `CSRF_SECRET`, `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS`                                                                       | Secrets must be at least 32 characters                                                               |
| Payments        | `PAYMENT_PROVIDER` (`none`, `sandbox`), `PAYMENT_WEBHOOK_SECRET`                                                                                               | `sandbox` is refused when `NODE_ENV=production`                                                      |
| Email and text  | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`, `SMS_PROVIDER` (`none`, `log`)                                             | Worker only, except `SMS_PROVIDER`, which the API reads to report truthfully whether texts go out    |
| Tenant defaults | `DEFAULT_CURRENCY`, `DEFAULT_TIMEZONE`                                                                                                                         | `PHP`, `Asia/Manila`; each business can change its own                                               |
| Assistant       | `AI_ENABLED`, `AI_PROVIDER`, `AI_FALLBACK_PROVIDER`, `AI_CONFIDENCE_THRESHOLD`, `AI_MAX_RESPONSE_TOKENS`                                                       | Only `heuristic` is implemented; other provider names fall back to it with a warning in the log      |

Values containing `dev-only` are rejected for the signing secrets, database URLs, storage secret and webhook secret when `NODE_ENV` is `staging` or `production`.

Business-level settings (currency, timezone, tax rate, policies, site switches, reminder hours) are rows in `tenants` and `business_settings`. Platform-wide settings are rows in `platform_settings`. Plans and their limits are rows in `subscription_plans`.

## Observability

- Structured JSON logs (pino) from the API and worker, with request id, and user and tenant ids on the access-log line. Passwords, tokens, cookies and authorization headers are redacted by path (`packages/config/src/logger.ts`). Query strings are not logged.
- `GET /health/live` and `GET /health/ready` (PostgreSQL and Redis). The readiness answer names the dependency that is down.
- Audit log and security events in the database; see [security architecture](../security/security-architecture.md#audit-and-security-event-logging).

## What is not here yet

- **Error monitoring.** No Sentry-compatible adapter or other error tracker is wired in; errors go to the log only.
- **Metrics and tracing.** None.
- **Caching.** Redis holds queues and rate-limit counters only. Sessions, permissions, public catalogue pages and report results are read from PostgreSQL every time.
- **A worker tenant context.** No job runs under row-level security; every worker query uses the platform role.
- **Queued reports and documents.** There are no `reports` or `documents` queues; PDFs and reports are produced inside the request.
- **Staging and production manifests.** `infrastructure/` contains the Dockerfile, the local compose file and a development script; see the deployment documents for the rest.
- **CI has not run.** `.github/workflows/ci.yml` exists (install, migrate, seed, format, lint, typecheck, unit and integration tests, build) but PROGRESS.md records that it has never executed, because the repository has no remote.
- **The storage bucket's cross-origin rule in deployed environments** must be set by infrastructure; the API sets it only in development and test.

## Differences from the original design

| ARCHITECTURE.md says                                                                    | The code does                                                                                                                                          |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Queues `notifications`, `booking-holds`, `reminders`, `billing`, `reports`, `documents` | Queues `system`, `mail`, `billing`, `bookings`, `notifications`, `maintenance`                                                                         |
| Jobs carry a tenant id and run under the same row-level security as a request           | The worker uses only the `BYPASSRLS` role                                                                                                              |
| In-process domain event bus and a transactional outbox table                            | Direct service calls; notifications are rows written in the caller's transaction and polled by the worker                                              |
| Web route groups `(platform)` at `/platform/*`, `(tenant)`, `(portal)`                  | `/admin`, `/app`, `/[slug]` (public site and account area together), and a `(public)` group for sign-in pages                                          |
| Error monitoring behind a Sentry-compatible adapter                                     | Not implemented                                                                                                                                        |
| Uploads validated for size, type and magic bytes                                        | Size and type are fixed by the signed link; after upload the size and the leading bytes (JPEG, PNG, WebP, PDF signatures) are checked. No malware scan |
| OpenAPI generated from the Zod schemas                                                  | Only the health probes attach schemas; other routes are listed with a summary                                                                          |
