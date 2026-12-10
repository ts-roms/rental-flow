# Local development

## Requirements

| Tool    | Version          |
| ------- | ---------------- |
| Node.js | 24.11 or newer   |
| pnpm    | 12.x             |
| Docker  | Engine + Compose |

Works on Windows, macOS, and Linux. No script depends on a particular shell.

## First run

```sh
cp .env.example .env
pnpm install
pnpm infra:up
pnpm db:deploy
pnpm dev
```

| Service           | URL                                 |
| ----------------- | ----------------------------------- |
| Web               | http://localhost:3000               |
| API               | http://localhost:4100               |
| API documentation | http://localhost:4100/api/docs      |
| OpenAPI JSON      | http://localhost:4100/api/docs-json |
| Mailpit (email)   | http://localhost:8025               |
| Storage console   | http://localhost:9001               |
| PostgreSQL        | localhost:5440                      |
| Redis             | localhost:6380                      |

The default ports avoid the standard 5432 and 6379 so that RentFlow can run next to other local databases. Every port is set in `.env`; if you change `POSTGRES_PORT` or `REDIS_PORT`, change the matching connection URLs in the same file.

## Demo data

`pnpm demo:seed` fills the running development stack with one demo business, "Demo Rentals" (`/demo-rentals`): two branches, seven staff across the roles, about twenty customers, a catalogue that covers the three inventory models (cars, gowns and cameras as assets; courts as bookable resources; chairs, tables and tents as counted stock), about 70 bookings over the last three months and the next one, rentals that are out and overdue, payments, deposits, refunds, maintenance work and a published public site. It needs `pnpm dev` (API, worker) and the backing services to be running, because it creates everything by calling the API as the business's own people would. Invitations are read from Mailpit.

```sh
pnpm demo:seed                       # creates Demo Rentals; stops if it already exists
pnpm demo:seed --copy                # seeds another copy as "Demo Rentals 2", then 3, ...
pnpm demo:seed --name "Acme Rentals" # seeds under another name
pnpm demo:seed --historic-payments   # also dates payments in the past (see below)
pnpm demo:seed --help
```

- **Sign-ins.** The owner, each staff member with their role, one customer and the public site address are written to `demo-logins.txt` at the repository root (`demo-logins-<slug>.txt` for a copy). The file is git-ignored and is the only place the password appears. Set `DEMO_SEED_PASSWORD` in `.env` to choose the password; otherwise a random one is generated. Every address is on `demo.rentflow.test`, so mail goes to Mailpit only.
- **Safety.** The command refuses to run with `NODE_ENV=production`, and refuses an API that is not on a local development host (`localhost`, `127.0.0.1`, `*.localhost`, `*.test`) unless `--allow-remote` is given. `DEMO_SEED_API_URL`, `DEMO_SEED_WEB_URL` and `DEMO_SEED_MAIL_URL` say where the stack is when it is not on the default ports. It never changes another business.
- **No reset.** Payments, ledger entries and deposit movements are append-only, so a demo business cannot be deleted and seeded again. Use `--copy`, or reset the development database.
- **What uses the database directly.** Only what has no API: marking the demo accounts' email verified, putting the business on the Professional plan, clearing rate-limit counters, and backdating. Bookings, payments, rentals and everything else go through the API.
- **Dates.** Bookings, hand-overs, returns, late fees, damage reports, customers and maintenance work are dated in the past. Payments, refunds, deposit movements and ledger entries are dated when the seed runs: the ledger and deposit movements cannot be changed after they are written, and dating only the payment would make the collections report disagree with revenue. So the money reports show the whole history on the day of the seed, and agree with each other. `--historic-payments` dates the payments themselves in the past (collections by day then look historical) while revenue, deposits and refunds stay on the day of the seed. Booking status history, audit entries, notifications, agreements and receipts also carry the day of the seed.

## Backing services

`pnpm infra:up` starts four containers and returns once all are healthy:

- **postgres** — PostgreSQL 18. On first start, `infrastructure/docker/postgres/init-roles.sh` creates the `rentflow` database and three roles.
- **redis** — Redis 8 with `noeviction`, as BullMQ requires.
- **storage** — RustFS, an S3-compatible object store, on port 9000. The API creates the bucket named in `S3_BUCKET` on start-up in development. Agreements, inspection photographs and customer documents are kept here; browsers upload and download through short-lived signed links, so the API integration tests need it running too.
- **mailpit** — captures outgoing email; nothing leaves your machine.

`pnpm infra:down` stops them and keeps the data. To wipe everything, including the database:

```sh
docker compose -f infrastructure/docker/docker-compose.yml --env-file .env down --volumes
```

## Database roles

| Role                | Used by                       | Can do                                           |
| ------------------- | ----------------------------- | ------------------------------------------------ |
| `rentflow_migrator` | `pnpm db:*` only              | Owns the schema; runs DDL                        |
| `rentflow_app`      | API and worker at run time    | Read and write rows; row-level security applies  |
| `rentflow_platform` | Platform administration paths | Read and write rows across tenants (`BYPASSRLS`) |

The running application never connects as the migrator.

## Environment

One `.env` at the repository root serves every app. The API and worker validate it at start-up and refuse to start if a variable is missing or invalid; the error names the variable and the reason, never the value.

Variables already set in the process environment override the file.

## Troubleshooting

| Symptom                                                  | Cause and fix                                                                                                          |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `Invalid environment configuration` at start-up          | The listed variables are missing or malformed in `.env`. Compare with `.env.example`.                                  |
| `/health/ready` returns 503                              | The `details` array names what is down. Run `pnpm infra:up`.                                                           |
| `port is already allocated` from Docker                  | Another program uses that port. Change the port in `.env` (and the matching URL).                                      |
| `permission denied for schema public` during a migration | `DATABASE_MIGRATION_URL` points at the wrong role. It must be `rentflow_migrator`.                                     |
| Roles are missing after changing passwords in `.env`     | The init script runs only on an empty data volume. Recreate with `down --volumes`, then `infra:up`.                    |
| `ERR_PNPM_IGNORED_BUILDS` on install                     | A new dependency has an install script. Review it, then allow or deny it under `allowBuilds` in `pnpm-workspace.yaml`. |
| Web shows "The API could not be reached"                 | The API is not running or `NEXT_PUBLIC_API_URL` is wrong. Restart `pnpm dev` after changing it.                        |
