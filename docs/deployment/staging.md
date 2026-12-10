# Staging

Phase 12. One host running everything in Docker Compose: a reverse proxy, the web application, the API, the worker, a migration job, Redis, PostgreSQL, an S3-compatible object store and a mail catcher.

Files: `infrastructure/deployment/docker-compose.yml` (shared), `infrastructure/deployment/docker-compose.staging.yml`, `infrastructure/deployment/caddy/`, `infrastructure/deployment/.env.staging.example`, `infrastructure/docker/Dockerfile`.

**What was verified, and how.** On 2026-12-10 the stack described here was started on a development machine (Windows, Docker Desktop) with throwaway secrets, host names under `.localhost`, ports 18080/18443 and Caddy's local certificate authority in place of Let's Encrypt. Everything in the "Verified" column below was observed in that run. Nothing was run on a real server with a public name, so certificate issuance by Let's Encrypt is not verified.

## What is not here yet

- **A run on a real host.** Public DNS, Let's Encrypt issuance and renewal, and a firewall have not been exercised.
- **A registry and a release pipeline.** Images are built with `docker compose build` on the host or pushed by hand. CI does not build them yet.
- **Error tracking, metrics and alerting.** The code has structured logs and two health endpoints and nothing else; see [production.md](production.md#logs-and-monitoring).
- **Zero-downtime deploys.** One container per service: a deploy restarts the API for a few seconds.
- **Access control in front of staging.** The site is public once DNS points at it, including the API documentation at `/api/docs`. Restrict it at the firewall or add authentication in the proxy if that matters.
- **The platform-administrator command inside a container.** The command exists and is documented below; it was not run in the trial stack.
- **Sign-in on a tenant's custom domain.** An application limitation, unchanged; see [Custom tenant domains](#custom-tenant-domains).

## Topology

```
                     ports 80, 443
                          |
                       [caddy] ------------------------------+
        /api/*, /health/* |        everything else           | storage.<domain>
                       [api:4100]      [web:3000]         [storage:9000]
                          |
        +-----------------+--------------------+
   [postgres:5432]   [redis:6379]         [worker] ---> [mailpit:1025]

   [migrate]       runs once per `up`, before api and worker start
   [storage-init]  runs once per `up`, creates the bucket and its cross-origin rule
```

| Service        | Image                        | Published                      | Notes                                                           |
| -------------- | ---------------------------- | ------------------------------ | --------------------------------------------------------------- |
| `caddy`        | `caddy:2.10`                 | 80, 443 (TCP), 443 (UDP)       | TLS, routing                                                    |
| `web`          | `<prefix>/web:<version>`     | none                           | Next.js standalone                                              |
| `api`          | `<prefix>/api:<version>`     | none                           | NestJS                                                          |
| `worker`       | `<prefix>/worker:<version>`  | none                           | BullMQ jobs, email                                              |
| `migrate`      | `<prefix>/migrate:<version>` | none                           | `prisma migrate deploy`, then the reference-data seed; exits    |
| `redis`        | `redis:8-alpine`             | none                           | append-only file, `noeviction`                                  |
| `postgres`     | `postgres:18-alpine`         | none                           | roles created by `infrastructure/docker/postgres/init-roles.sh` |
| `storage`      | RustFS, pinned by digest     | none (reached through `caddy`) | S3-compatible                                                   |
| `storage-init` | the API image                | none                           | `infrastructure/deployment/storage-init.mjs`; exits             |
| `mailpit`      | Mailpit, pinned by digest    | `127.0.0.1:8025`               | captures all email; delivers nothing                            |

Two networks. `backend` is internal (no route outside the host) and holds PostgreSQL, Redis and the object store. `frontend` carries the proxy and outbound traffic. No database port is published; `docker compose config` on both environment files shows only the proxy's ports and Mailpit's loopback port.

## Domains and TLS

**One host name serves the web application and the API.** Caddy sends `/api/*` and `/health/*` to the API and everything else to the web application. This layout follows from how sessions work:

- The API sets `rf_access` (path `/`) and `rf_refresh` (path `/api/v1/auth`) as `HttpOnly`, `SameSite=Lax` cookies, `Secure` when `APP_URL` is `https://`, and host-only unless `COOKIE_DOMAIN` is set (`apps/api/src/common/security/cookies.ts`).
- State-changing requests whose `Origin` is not in `CORS_ORIGINS` are refused (`apps/api/src/common/security/origin.middleware.ts`).

With one origin, `CORS_ORIGINS` is just `APP_URL`, `COOKIE_DOMAIN` stays empty, and nothing is cross-site.

| Variable         | Example                       | Meaning                                                  |
| ---------------- | ----------------------------- | -------------------------------------------------------- |
| `APP_DOMAIN`     | `staging.example.com`         | The site Caddy serves and gets a certificate for         |
| `APP_URL`        | `https://staging.example.com` | The same, as an origin; also compiled into the web image |
| `CORS_ORIGINS`   | `https://staging.example.com` | Origins that may call the API with cookies               |
| `STORAGE_DOMAIN` | `storage.staging.example.com` | Public name of the object store                          |
| `TRUST_PROXY`    | `1`                           | Caddy is the only hop in front of the API                |

**Why the object store has a public name.** Browsers upload and download files directly, through short-lived signed links made by the API. The links carry the host name in their signature, so the API must sign for the name browsers use: `S3_ENDPOINT=https://<STORAGE_DOMAIN>`.

**The web image is built per environment.** `NEXT_PUBLIC_API_URL` is compiled into the browser bundle; the compose file passes `APP_URL` as that build argument. An image built for one address will call the wrong API at another.

**Server-side calls.** The web server also calls the API, at the same public address, while rendering pages and when resolving custom domains. Inside the Docker network `APP_DOMAIN` and `STORAGE_DOMAIN` are aliases of the proxy container, so those calls stay on the host.

**Why Caddy.** Caddy obtains and renews certificates with no extra configuration, and it can issue a certificate for a name it has never seen at the moment the first request arrives, after asking an HTTP endpoint whether the name is allowed. Custom tenant domains need exactly that. Traefik can do the first part but needs either the Docker socket mounted into the proxy or a static list of host names, and has no equivalent of the permission check.

**Certificates.** Let's Encrypt, automatically, for `APP_DOMAIN` and `STORAGE_DOMAIN`, when both names resolve to the host and ports 80 and 443 are reachable. They are stored in the `caddy-data` volume. `TLS_ISSUER=internal` makes Caddy sign with its own authority instead, for a trial on a machine with no public name; browsers then warn.

### Custom tenant domains

What the application does is described in [modules/customers.md](../modules/customers.md#custom-domains). For a tenant's domain to work in a deployment:

1. The business adds the domain in the application and proves control with the DNS record it is shown. The plan must include custom domains.
2. The business points the domain (A/AAAA or CNAME) at this host.
3. On the first HTTPS request for that name, Caddy asks the API (`GET /api/v1/store-domains/resolve?host=…`) whether the domain is verified, and requests a certificate only if the answer is 200. This is the `on_demand_tls` block in `caddy/Caddyfile`.
4. The web application receives the request with its `Host` header unchanged and serves that business's site.

Limits, all from the application rather than the proxy:

- The browser bundle calls the API at `APP_URL`, which is another origin when the page is on a custom domain. Browser calls from that domain are refused unless its origin (`https://shop.example.org`) is added to `CORS_ORIGINS`, which is read at start-up: adding a domain means restarting the API. The same origin must be allowed by the bucket's cross-origin rule for uploads.
- Sign-in on a custom domain does not work: the session cookies belong to `APP_DOMAIN` and are `SameSite=Lax`. Customers sign in at the service's own address. This is the known limitation recorded in `modules/customers.md`. Caddy does route `/api/*` on a custom domain to the API, but the web application does not use that path.

Verified in the trial: the permission check answers 404 for an unverified domain and 422 for a string that is not a domain; the web application answers 404 for an unverified host. Not verified: issuing a certificate for a verified domain, which needs public DNS.

## Environment

Copy the template and fill in every `CHANGE_ME`:

```sh
cp infrastructure/deployment/.env.staging.example infrastructure/deployment/.env.staging
chmod 600 infrastructure/deployment/.env.staging
```

The copy is ignored by git. The template lists every variable in `packages/config/src/env.ts` with its limits and says how to generate each secret. Points that matter:

- `NODE_ENV=staging`. The API refuses to start if any secret still contains `dev-only`.
- Database passwords become part of a connection URL; generate them from letters and digits only (`openssl rand -hex 24`).
- The three database passwords are applied only when the PostgreSQL volume is first created.
- Leave `PAYMENT_WEBHOOK_SECRET` commented out unless a payment provider is set. An empty value is rejected.
- Each service receives only the variables it reads. The schema owner's connection string goes to the migration job and to nothing else.

## Commands

All from the repository root. A shell function keeps them short:

```sh
dc() {
  docker compose --env-file infrastructure/deployment/.env.staging \
    -f infrastructure/deployment/docker-compose.yml \
    -f infrastructure/deployment/docker-compose.staging.yml "$@"
}
```

### First deploy

```sh
dc build                 # or: dc pull, when images come from a registry
dc up -d --wait
dc ps
```

`up --wait` returns when every service is healthy. Order: PostgreSQL and the object store become healthy; `migrate` applies all migrations and seeds permissions, system roles and plans; `storage-init` creates the bucket; then the API and worker start; then the web application; then the proxy.

Create the first platform administrator (the password is read from your terminal, not stored):

```sh
read -rs PLATFORM_ADMIN_PASSWORD && export PLATFORM_ADMIN_PASSWORD
dc run --rm -e PLATFORM_ADMIN_EMAIL=admin@example.com -e PLATFORM_ADMIN_PASSWORD \
  api node dist/cli/create-platform-admin.js
unset PLATFORM_ADMIN_PASSWORD
```

### Routine deploy

```sh
# 1. Back up first (see backup-recovery.md).
PG_CONTAINER=$(dc ps -q postgres) infrastructure/scripts/backup.sh --dir /var/backups/rentflow

# 2. Set RENTFLOW_VERSION in .env.staging to the new tag, then:
dc build        # or dc pull
dc up -d --wait
```

Migrations always run first: the API and worker depend on the `migrate` job having exited successfully, so the new version of either is not started when a migration fails, and `up` reports the failure. Read it with `dc logs migrate`. (A failing migration was not rehearsed in the trial.)

### Rollback

Set `RENTFLOW_VERSION` back to the previous tag and run `dc up -d --wait`. This returns the code, not the schema: Prisma migrations only go forward. If the release being rolled back included a migration the old code cannot work with, restore the backup taken in step 1 as described in [backup-recovery.md](backup-recovery.md).

### Health, logs, access

```sh
curl -fsS https://staging.example.com/health/live     # the API process answers
curl -fsS https://staging.example.com/health/ready    # and PostgreSQL and Redis answer; 503 names what is down
dc logs -f api worker
dc exec postgres psql -U postgres -d rentflow         # the database has no published port
ssh -L 8025:127.0.0.1:8025 <host>                     # then open http://localhost:8025 for captured email
```

Container logs are JSON, kept by Docker in files of 10 MB, five per container.

## Container hardening

| Service                   | Read-only root | Capabilities                                   | `no-new-privileges` | User             |
| ------------------------- | -------------- | ---------------------------------------------- | ------------------- | ---------------- |
| `api`, `web`, `worker`    | yes            | all dropped                                    | yes                 | `node`           |
| `migrate`, `storage-init` | yes            | all dropped                                    | yes                 | `node`           |
| `caddy`                   | yes            | all dropped, `NET_BIND_SERVICE` added          | yes                 | root             |
| `redis`                   | yes            | all dropped, `CHOWN`, `SETUID`, `SETGID` added | yes                 | drops to `redis` |
| `mailpit`                 | yes            | all dropped                                    | yes                 | image default    |
| `postgres`, `storage`     | no             | image default                                  | yes                 | image default    |

PostgreSQL's entrypoint changes user and file ownership, and the object store was not tried with a read-only root, so those two keep the image defaults. Writable paths in the read-only containers are `tmpfs` mounts (`/tmp`; Next.js's cache directory in `web`) and named volumes.

Memory and CPU limits are set per service. They are starting points, not the result of a load test. For reference, idle memory in the trial: API 128 MiB, web 53 MiB, PostgreSQL 53 MiB, object store 26 MiB, proxy 20 MiB, Mailpit 7 MiB, Redis 6 MiB.

## Images

Built from `infrastructure/docker/Dockerfile`. Sizes as reported by `docker image inspect` on 2026-12-10:

| Target    | Before  | After  | What changed                                                                                                  |
| --------- | ------- | ------ | ------------------------------------------------------------------------------------------------------------- |
| `api`     | 858 MB  | 444 MB | Prisma CLI, its studio and local engine, TypeScript and their dependencies removed; sources and tests removed |
| `worker`  | 736 MB  | 324 MB | The same                                                                                                      |
| `migrate` | 3697 MB | 702 MB | Was the whole build stage; now only the database package with the Prisma CLI, and runs as `node`              |
| `web`     | 310 MB  | 310 MB | Unchanged                                                                                                     |

How the runtime images were trimmed: `@prisma/client` declares the `prisma` command-line tool and `typescript` as optional peer dependencies, and pnpm installs them. `infrastructure/docker/prune-optional-peers.mjs` walks the dependency graph from the application, skipping only those two named optional peers, and deletes what it never reaches (132 packages, 254 MB in the API). Query compilers for databases other than PostgreSQL are deleted too. The build then checks that BullMQ can still load `ioredis` and that the API's whole module graph imports.

A first version of the trimming removed every optional peer. That broke the worker, because BullMQ loads `ioredis` as an optional peer and the worker does not list it itself; the trial stack caught it, and the script now removes only what it is told to.

## Verified

| Check                                                                          | Result                                                                                                                                   |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `docker compose config` for staging and production with the example files      | Valid; a missing required variable stops with its name                                                                                   |
| `dc up -d --wait` from nothing                                                 | All services healthy, in under a minute with images already built; `migrate` applied 14 migrations and seeded 41 permissions and 4 plans |
| Through the proxy: `/health/live`, `/health/ready`, `/`, `/login`, `/api/docs` | 200; readiness reports database and Redis up                                                                                             |
| `POST /api/v1/auth/login` with a foreign `Origin` / with the site's own        | 403 `ORIGIN_NOT_ALLOWED` / 422 validation error                                                                                          |
| Sign-up through the proxy                                                      | 201; cookies `HttpOnly; Secure; SameSite=Lax`, no `Domain`; `/auth/me` 200; `/branches` 200 with 1 branch, 401 without cookies           |
| Worker                                                                         | Confirmation email arrived in Mailpit                                                                                                    |
| Object store through its public name                                           | Signed PUT 200, signed GET 200, unsigned GET 403, preflight from the web origin allowed                                                  |
| Web server to API through the proxy alias                                      | Unverified custom host answered 404 (a failed lookup would answer 503)                                                                   |
| Read-only root in `api` and `web`                                              | Writing under `/app` refused; `/tmp` and the Next.js cache writable                                                                      |
| `PAYMENT_WEBHOOK_SECRET` unset                                                 | Absent from the API's environment; the API started                                                                                       |
| API image with `NODE_ENV=production`                                           | Health 200, strict content security policy present, `/api/docs` 404; `PAYMENT_PROVIDER=sandbox` refused at start-up                      |
| Slimmed API image against the development PostgreSQL and Redis                 | `/health/live` 200, `/health/ready` 200, a database read answered                                                                        |
| Backup and restore with the stack's own PostgreSQL container                   | Restored copy matched; see [backup-recovery.md](backup-recovery.md)                                                                      |
| HTTP on port 80                                                                | 308 redirect to HTTPS                                                                                                                    |

In the trial, Node in the `web` and `api` containers was told to trust Caddy's local authority so that their calls through the proxy could be checked. With Let's Encrypt certificates no such step exists.
