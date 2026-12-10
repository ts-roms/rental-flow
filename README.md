# RentFlow

Universal rental management SaaS platform: one configurable engine for dress, vehicle, court, equipment, venue, and custom rental businesses.

**Status: Phase 1 of 12 complete (architecture and infrastructure).** No business features exist yet. See [PROGRESS.md](PROGRESS.md) for exactly what is and is not built.

## Documents

| Document                                         | Purpose                                |
| ------------------------------------------------ | -------------------------------------- |
| [CLAUDE.md](CLAUDE.md)                           | Master specification                   |
| [PROJECT_ANALYSIS.md](PROJECT_ANALYSIS.md)       | Repository inspection, versions, risks |
| [ARCHITECTURE.md](ARCHITECTURE.md)               | System architecture and decisions      |
| [DATABASE_DESIGN.md](DATABASE_DESIGN.md)         | Tables, constraints, tenant isolation  |
| [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) | Scope and exit criteria for each phase |
| [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md) | Milestones and sequencing              |
| [PROGRESS.md](PROGRESS.md)                       | Live checklist                         |
| [CHANGELOG.md](CHANGELOG.md)                     | Change history                         |
| [docs/](docs/README.md)                          | Detailed documentation index           |

## Stack

Next.js 16 · React 19 · Tailwind 4 · NestJS 12 · Prisma 7 · PostgreSQL 18 · Redis 8 · BullMQ 6 · TypeScript 6 · pnpm workspaces · Turborepo · Vitest.

## Repository layout

```
apps/
  api/        NestJS REST API            http://localhost:4100
  worker/     BullMQ background worker
  web/        Next.js application        http://localhost:3000
packages/
  config/     Environment schema, logger, shared tsconfig
  database/   Prisma schema, migrations, generated client
  types/      Framework-free shared types
  validation/ Zod schemas shared by web and api
  sdk/        Typed API client
  ui/         Component library
infrastructure/
  docker/     Compose file, Dockerfile, database init
  scripts/    Development and operations scripts
docs/
```

## Quick start

Requirements: Node.js 24.11 or newer, pnpm 12, Docker.

```sh
cp .env.example .env      # local-only placeholder credentials
pnpm install
pnpm infra:up             # PostgreSQL, Redis, object storage, Mailpit
pnpm db:deploy            # apply migrations
pnpm dev                  # api + worker + web
```

Then open:

- Web: http://localhost:3000
- API readiness: http://localhost:4100/health/ready
- API documentation: http://localhost:4100/api/docs
- Captured email: http://localhost:8025

Full instructions and troubleshooting: [docs/deployment/local-development.md](docs/deployment/local-development.md).

## Commands

| Command                 | What it does                                  |
| ----------------------- | --------------------------------------------- |
| `pnpm dev`              | Run api, worker, and web with reload          |
| `pnpm build`            | Build every project                           |
| `pnpm lint`             | ESLint, including architecture boundary rules |
| `pnpm typecheck`        | TypeScript across the workspace               |
| `pnpm test`             | Unit tests (no external services needed)      |
| `pnpm test:integration` | Tests against the real PostgreSQL and Redis   |
| `pnpm format`           | Prettier                                      |
| `pnpm infra:up`         | Start backing services and wait until healthy |
| `pnpm infra:down`       | Stop backing services (data volumes are kept) |
| `pnpm db:migrate`       | Create and apply a migration in development   |
| `pnpm db:deploy`        | Apply pending migrations                      |
| `pnpm db:generate`      | Regenerate the Prisma client                  |

## Security notes

- `.env` is git-ignored. `.env.example` contains local placeholders only; never reuse them outside your machine.
- The application connects to PostgreSQL as `rentflow_app`, which cannot change the schema and is subject to row-level security. Migrations use a separate owner role.
- Legal and regulatory compliance (Data Privacy Act, BIR invoicing, e-signature validity) requires review by qualified professionals before production use. Nothing in this repository is a claim of compliance.
