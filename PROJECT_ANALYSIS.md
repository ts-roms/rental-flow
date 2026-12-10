# RentFlow — Project Analysis

Date of inspection: 2026-12-09

## 1. Current state of the repository

| Item                    | Finding                                                                                             |
| ----------------------- | --------------------------------------------------------------------------------------------------- |
| Files present           | `CLAUDE.md` only (the master specification)                                                         |
| Version control         | Not a git repository at inspection time                                                             |
| Existing frameworks     | None                                                                                                |
| Existing database       | None                                                                                                |
| Existing dependencies   | None (`package.json` absent)                                                                        |
| Existing modules        | None                                                                                                |
| Code quality            | Not applicable — no code                                                                            |
| Reusable implementation | None                                                                                                |
| Architecture conflicts  | None — nothing exists to conflict with the specification                                            |
| Security issues         | None in code. No `.gitignore` exists yet, so secrets hygiene must be set up before the first commit |

**Conclusion: this is a greenfield project.** Nothing needs to be preserved, migrated, or replaced. Every component in the specification is a missing component.

## 2. Local development environment (verified by running the tools)

| Tool          | Version                                   | Note                                                      |
| ------------- | ----------------------------------------- | --------------------------------------------------------- |
| Node.js       | 24.21.0                                   | Satisfies Next.js 16 (>=20.9) and Prisma 7 (>=24.0)       |
| pnpm          | 12.11.2                                   | Used as the workspace package manager                     |
| npm           | 11.19.0                                   | Not used for installs                                     |
| git           | 2.56.1                                    | Available                                                 |
| Docker Engine | 29.9.3 (Linux containers), Compose v5.7.0 | Daemon running                                            |
| psql client   | 18.4                                      | Server will run in Docker                                 |
| redis-cli     | not installed                             | Redis runs in Docker; use `docker exec` for CLI access    |
| OS            | Windows 11                                | Scripts must be cross-platform (no bash-only npm scripts) |

## 3. Dependency versions selected

Versions were read from the npm registry on the inspection date. Two packages are deliberately **not** on their `latest` tag:

| Package                 | `latest` tag | Selected   | Reason                                                                                                                                                                     |
| ----------------------- | ------------ | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| typescript              | 7.0.2        | **6.0.3**  | `@nestjs/cli` 12 depends on `~6.0.2`; `typescript-eslint` 8.75 supports `<6.1.0`; `@nestjs/swagger` 12 supports `^5.5 \|\| ^6.0`. TypeScript 7 is outside all three ranges |
| prisma / @prisma/client | 8.0.0-rc.42  | **7.10.1** | `latest` currently points at a release candidate. A financial system should not ship on an RC ORM. 7.10.1 is the newest stable line (`prev` tag)                           |

Everything else uses the current stable release:

| Area         | Package                                            | Version   |
| ------------ | -------------------------------------------------- | --------- |
| Frontend     | next                                               | 16.5.x    |
|              | react / react-dom                                  | 19.3.x    |
|              | tailwindcss                                        | 4.3.x     |
|              | shadcn (CLI, components copied into `packages/ui`) | 4.24.x    |
|              | lucide-react                                       | 1.89.x    |
|              | react-hook-form                                    | 7.93.x    |
|              | @tanstack/react-query                              | 5.108.x   |
| Shared       | zod                                                | 4.6.x     |
|              | decimal.js                                         | 10.6.x    |
| Backend      | @nestjs/*                                          | 12.x      |
|              | @nestjs/swagger                                    | 12.1.x    |
|              | bullmq                                             | 6.7.x     |
|              | ioredis                                            | 6.1.x     |
|              | pino                                               | 10.4.x    |
|              | argon2                                             | 0.45.x    |
| Tooling      | turbo                                              | 2.11.x    |
|              | eslint                                             | 10.16.x   |
|              | typescript-eslint                                  | 8.75.x    |
|              | vitest                                             | 5.1.x     |
|              | @playwright/test                                   | 1.65.x    |
| Infra images | postgres                                           | 18-alpine |
|              | redis                                              | 8-alpine  |

## 4. Missing components

Everything. Grouped by the specification's phases:

1. Monorepo, tooling, Docker, CI, configuration, logging, health checks.
2. Identity, sessions, RBAC, tenant isolation (application layer + PostgreSQL RLS).
3. Platform administration, plans, subscriptions, entitlements, invoices.
4. Category engine, products, variants, three inventory models.
5. Rental configuration and deterministic pricing engine.
6. Availability and booking engine with database-enforced double-booking prevention.
7. Rental lifecycle, inspections, contracts, PDF generation.
8. Payments, deposits, refunds, immutable ledger, gateway adapters.
9. Public booking site and customer portal.
10. Maintenance and notification engine.
11. Reports and heuristic AI assistant.
12. Audit, security testing, E2E, production deployment.

## 5. Risks identified up front

| #   | Risk                                                                      | Mitigation                                                                                                                                                                                  |
| --- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Scope: ~30 backend modules, 3 frontends, ~70 tables                       | Strict phase order; each phase ends with lint, typecheck, build, tests actually run                                                                                                         |
| R2  | Cross-tenant data leakage                                                 | Tenant context from the authenticated session only; tenant-scoped Prisma access; PostgreSQL RLS as a second layer; composite `(tenant_id, id)` foreign keys; dedicated isolation test suite |
| R3  | Double booking under concurrency                                          | `EXCLUDE USING gist` constraints on allocation time ranges; `SELECT … FOR UPDATE` on quantity balances; concurrency tests against a real PostgreSQL                                         |
| R4  | Financial inaccuracy                                                      | `NUMERIC` columns, `decimal.js` arithmetic, append-only ledger, idempotency keys, pricing snapshots                                                                                         |
| R5  | Prisma cannot express exclusion constraints, RLS policies, or range types | Hand-written SQL inside Prisma migrations; `Unsupported("tstzrange")` columns; documented in `DATABASE_DESIGN.md`                                                                           |
| R6  | Legal/regulatory (Data Privacy Act, BIR invoicing, e-signature validity)  | Build the technical controls; flag in docs that compliance validation by qualified professionals is required before production. No legal-compliance claims in the product                   |
| R7  | Payment gateway integrations need merchant accounts                       | Provider adapter interface plus a manual/cash provider first; real gateways are adapters added when credentials exist                                                                       |
| R8  | Windows development host                                                  | Cross-platform scripts, Docker for all backing services, `.gitattributes` to normalise line endings                                                                                         |

## 6. Assumptions

- A single PostgreSQL database with shared schema and a `tenant_id` discriminator (not schema-per-tenant). Justified in `ARCHITECTURE.md`.
- Session model: short-lived JWT access token plus rotating opaque refresh token, both in `httpOnly` cookies.
- Local object storage is RustFS (S3-compatible; the MinIO community image is no longer published on Docker Hub); local email capture is Mailpit. Production providers are configuration, not code changes.
- SMS and online payment providers are implemented as adapters with a logging/no-op driver until real credentials are supplied.
- Test runner is Vitest across the monorepo (the specification allows Jest or Vitest); Supertest for API tests; Playwright for E2E.
