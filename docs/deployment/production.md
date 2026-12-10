# Production

Phase 12. The same containers as staging except the data stores: production points at a **managed PostgreSQL 18 service** and a **managed S3-compatible bucket** through environment variables, and runs neither in a container.

Files: `infrastructure/deployment/docker-compose.yml` (shared), `infrastructure/deployment/docker-compose.production.yml`, `infrastructure/deployment/caddy/Caddyfile`, `infrastructure/deployment/.env.production.example`.

**Nothing has been deployed to production.** This document describes a configuration that was validated as far as a development machine allows: `docker compose config` accepts both files with the example environment, the shared services ran in the staging trial described in [staging.md](staging.md#verified), and the API image was started with `NODE_ENV=production`. A managed database, a managed bucket, a real mail relay and Let's Encrypt were not involved in any test.

## What is not here yet

- **A production deployment.** Everything specific to production below is a procedure that has not been run.
- **Error tracking and metrics.** No Sentry, OpenTelemetry or metrics endpoint exists in the code. See [Logs and monitoring](#logs-and-monitoring).
- **Alerting and log shipping.** Logs stay in Docker's rotated files on the host.
- **High availability.** One host, one container per service. The host is a single point of failure for the application; the database and the files are not, if the managed services replicate.
- **Zero-downtime deploys** and a tested way to run more than one API or worker.
- **A CI job that builds and publishes images.** The job is proposed, not added.
- **A payment gateway, an SMS provider, MFA.** `PAYMENT_PROVIDER` must be `none` in production; `sandbox` is refused at start-up.
- **Compliance sign-off.** See the [pre-launch checklist](#pre-launch-checklist).
- **Secrets from a secret manager.** The compose files read an env file; rendering it from a secret manager at deploy time is recommended and not automated.

## Topology

```
                    ports 80, 443
                         |
                      [caddy]
       /api/*, /health/* |      everything else
                      [api:4100]     [web:3000]
                         |
        +----------------+-----------------+-----------------------+
   managed PostgreSQL   [redis:6379]    [worker] -> SMTP relay    managed object storage
   (private network)                                               (browsers reach it directly)

   [migrate]  runs once per `up`, before api and worker start
```

Redis stays a container, with an append-only file on a local volume and `maxmemory-policy noeviction`. It holds job queues, repeating-job schedules and rate-limit counters. To use a managed Redis instead, set `REDIS_URL`; it must also run with `noeviction`.

No database port is published, because there is no database container.

## Domains and TLS

Identical to staging, without the storage site: one host name, `APP_DOMAIN`, serves the web application and the API, so cookies are host-only and nothing is cross-site. The reasoning, the certificate handling and what custom tenant domains need are in [staging.md](staging.md#domains-and-tls).

Production specifics:

- `APP_URL` must be `https://`. The session cookies are marked `Secure` only then.
- Build the web image with production's `APP_URL`; it is compiled into the browser bundle.
- Leave `TLS_ISSUER` at its default.
- If a load balancer or CDN is placed in front of Caddy, add it to Caddy's `trusted_proxies` and raise `TRUST_PROXY` by one for each hop. Otherwise every request appears to come from the balancer and the per-address rate limits apply to all visitors together.
- The managed bucket must allow `PUT`, `GET` and `HEAD` from `APP_URL` in its cross-origin rule, with all request headers allowed and `ETag` exposed. Browsers upload to and download from the bucket directly.

## Before the first deploy

### PostgreSQL

Version 18 or newer: column defaults use `uuidv7()`. The extensions `btree_gist`, `pg_trgm` and `citext` must be installable by the database owner; the first migration creates them.

Roles are not created by migrations. Run once, as the service's administrator, with your own passwords:

```sql
CREATE ROLE rentflow_migrator LOGIN PASSWORD '…';
CREATE ROLE rentflow_app      LOGIN PASSWORD '…';
CREATE ROLE rentflow_platform LOGIN BYPASSRLS PASSWORD '…';
CREATE DATABASE rentflow OWNER rentflow_migrator;
REVOKE ALL ON DATABASE rentflow FROM PUBLIC;
GRANT CONNECT ON DATABASE rentflow TO rentflow_app, rentflow_platform;
```

These are the statements in `infrastructure/docker/postgres/init-roles.sh`, less `CREATEDB` for the migrator, which only development needs. Check two things with the provider: that its administrator may create a role with `BYPASSRLS`, and that it may create a database owned by another role. Neither was tested against a managed service.

| Role                | Variable                 | Given to               |
| ------------------- | ------------------------ | ---------------------- |
| `rentflow_app`      | `DATABASE_URL`           | API                    |
| `rentflow_platform` | `DATABASE_PLATFORM_URL`  | API, worker, the seed  |
| `rentflow_migrator` | `DATABASE_MIGRATION_URL` | The `migrate` job only |

Each API process opens two connection pools (one per role) and each worker one. Check their sum against the service's connection limit before adding replicas.

Turn on the provider's automated backups and point-in-time recovery, and create the separate backup role described in [backup-recovery.md](backup-recovery.md#which-role-takes-the-backup).

### Object storage

Create a private bucket, turn on versioning, set the cross-origin rule above, and create an access key limited to that bucket. The API creates neither the bucket nor the rule outside development.

### Environment

```sh
cp infrastructure/deployment/.env.production.example infrastructure/deployment/.env.production
chmod 600 infrastructure/deployment/.env.production
```

Replace every `CHANGE_ME`. No value may be shared with staging or development. The template covers every variable in `packages/config/src/env.ts`. With `NODE_ENV=production` the API refuses secrets containing `dev-only`, refuses `PAYMENT_PROVIDER=sandbox`, does not mount `/api/docs`, and sends a strict content security policy; the last three were observed with the API image.

## Commands

```sh
dc() {
  docker compose --env-file infrastructure/deployment/.env.production \
    -f infrastructure/deployment/docker-compose.yml \
    -f infrastructure/deployment/docker-compose.production.yml "$@"
}
```

### First deploy

```sh
dc pull            # or: dc build
dc up -d --wait
dc ps
curl -fsS https://app.example.com/health/ready
```

`migrate` applies every migration to the empty database and seeds permissions, system roles and the initial plans; the API and worker start only after it exits successfully. Then create the first platform administrator:

```sh
read -rs PLATFORM_ADMIN_PASSWORD && export PLATFORM_ADMIN_PASSWORD
dc run --rm -e PLATFORM_ADMIN_EMAIL=admin@example.com -e PLATFORM_ADMIN_PASSWORD \
  api node dist/cli/create-platform-admin.js
unset PLATFORM_ADMIN_PASSWORD
```

### Routine deploy: migrations first

1. Confirm that a recent backup exists, or take one ([backup-recovery.md](backup-recovery.md)).
2. Set `RENTFLOW_VERSION` in `.env.production` to the new immutable tag.
3. `dc pull && dc up -d --wait`.
4. `curl -fsS https://app.example.com/health/ready`, then `dc logs --since 5m api worker | grep -E '"level":"(error|fatal)"'`.

Step 3 runs `migrate` before anything else. The new API and worker are not started if it fails; read `dc logs migrate`, fix, and run step 3 again. The API is unavailable for the few seconds its container is replaced.

Write migrations so that the previous release still works against the new schema (add first, remove in a later release). Then step 3 can be undone without touching the database.

### Rollback

Set `RENTFLOW_VERSION` to the previous tag and `dc up -d --wait`. This restores code only; Prisma has no down-migrations. If the new schema is incompatible with the old code, either roll forward with a fix or restore the database to the moment before the deploy (the provider's point-in-time recovery, or the backup from step 1), accepting the loss of what was written since.

## Health checks

| Check                | Meaning                                                                      | Used by                                     |
| -------------------- | ---------------------------------------------------------------------------- | ------------------------------------------- |
| `GET /health/live`   | The API process answers                                                      | The API container's health check            |
| `GET /health/ready`  | PostgreSQL and Redis answer within 2 s each; 503 names the one that does not | External monitoring should poll this        |
| Web container        | `GET /` on the Next.js server answers                                        | Its health check                            |
| Worker container     | The process has stayed up for 20 s                                           | Its health check; there is no HTTP endpoint |
| `/status` (web page) | Shows the readiness report to people                                         | —                                           |

Object storage and the mail relay are not part of readiness. If the bucket is unreachable the API still starts and only file features fail.

## Logs and monitoring

What exists in the code:

- **Structured logs.** API and worker write one JSON object per line to standard output with pino (`packages/config/src/logger.ts`): `level`, `time`, `service`, and in the API `requestId`. Passwords, tokens, cookies and authorization headers are redacted.
- **A request log.** One `request` line per API request with method, path, status and `durationMs`; health probes are logged at `debug`. Every response carries `X-Request-Id`, and error bodies repeat it, so a user's report can be matched to a log line.
- **Job logs.** The worker logs `worker started`, `email sent`, and `job failed` with the queue, job and error.
- **Log rotation.** Docker keeps 10 MB × 5 files per container.

What does not exist: error tracking, metrics, traces, alerts, log shipping. Until they are added, the minimum for production is an external check that polls `/health/ready` and alerts on failure, and a way to search the container logs (`dc logs`, or a log driver that forwards them).

## Scaling notes

None of this has been load-tested.

- The API keeps no state in memory that matters: sessions are in PostgreSQL, rate-limit counters in Redis. More than one API container should therefore work, but the proxy configuration here names a single upstream and running several was not tried.
- The worker's repeating jobs are registered idempotently, and BullMQ allows several workers on one queue. Not tried.
- The web application caches custom-domain lookups per process for a minute.
- Resource limits in the compose files are starting points. Idle memory observed in the staging trial is listed in [staging.md](staging.md#container-hardening).
- The first thing to outgrow one host is likely PostgreSQL, which is already outside it.

## Pre-launch checklist

Technical:

- [ ] DNS for `APP_DOMAIN` points at the host; ports 80 and 443 open; all other inbound ports closed.
- [ ] `.env.production` complete, mode 600, not in git, secrets unique to production and stored in a secret manager.
- [ ] Managed PostgreSQL 18: three roles created, TLS required, reachable only from the host, automated backups and point-in-time recovery on.
- [ ] Bucket private, versioned, cross-origin rule set, access key limited to it.
- [ ] Mail relay credentials valid; sender domain has SPF and DKIM.
- [ ] `dc up -d --wait` succeeds; `/health/ready` is 200 from outside; the certificate is valid.
- [ ] Platform administrator created; its password changed and stored.
- [ ] A backup taken and **restored into a scratch database with `restore.sh`**, verification passing, on the production service.
- [ ] External monitoring on `/health/ready`; someone receives the alert.
- [ ] Rollback rehearsed once in staging.
- [ ] Open items in `docs/security/` and the known-gaps tables in `PROGRESS.md` reviewed.

Needing validation by qualified people outside the engineering team. **None of these is done, and nothing in this repository establishes compliance:**

- [ ] **Data Privacy Act of 2012 (RA 10173) and National Privacy Commission guidance.** The platform stores personal data of tenants' staff and customers, including identity documents. To be assessed: registration with the NPC where required, appointment of a data protection officer, privacy notices and consent, data-sharing and outsourcing agreements with tenants (the platform acts as a processor for them), retention and deletion periods, breach notification procedure, and whether hosting region and cross-border transfers are acceptable.
- [ ] **BIR invoicing and tax.** Subscription invoices and tenants' receipts are generated by the application. Whether they meet Bureau of Internal Revenue requirements for invoices and receipts, including any registration or accreditation of a computerised system, numbering, required fields and retention, must be confirmed by an accountant or tax adviser before they are issued as official documents.
- [ ] **Electronic signatures.** Agreements record a customer's acknowledgment. Whether that suffices for a given tenant's contracts is a legal question.
- [ ] **Payments.** When a gateway is added: its contractual and regulatory requirements, and that no card data touches this system.
- [ ] **Terms of service and privacy policy** for the platform itself.
- [ ] **An independent security review or penetration test.**
