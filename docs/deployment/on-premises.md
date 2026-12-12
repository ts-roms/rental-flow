# On-premises installation

RentFlow on a customer's own server: one business, one server, everything in Docker Compose behind one HTTPS address. It is the same code and the same images as the hosted service, started with `DEPLOYMENT_MODE=onprem`. What the business may use comes from a signed licence file instead of a subscription; see [Licensing](../modules/licensing.md).

Files: `infrastructure/onprem/` (compose file, proxy configuration, env template, scripts). The scripts reuse `infrastructure/scripts/backup.sh` and `restore.sh`, `infrastructure/docker/postgres/init-roles.sh` and `infrastructure/deployment/storage-init.mjs`.

**What was verified, and how.** The package was run on a development machine (Windows 11, Docker Desktop 29.9, scripts under Git Bash) with throwaway secrets, the name `rentflow.localhost` and ports 18080/18443, in two runs.

- _2026-12-11, `TLS_MODE=internal`, images built from the working tree:_ `install.sh` created the business, the owner and the administrator and installed a licence; every service reported healthy; through the proxy over HTTPS the application answered, sign-up and the plan and invoice routes answered 404, the administrator read the licence, and the owner uploaded and downloaded a file; `backup.sh`, `restore.sh` (onto emptied volumes, files and certificate authority included) and `upgrade.sh` (to a re-tagged copy of the same images) completed.
- _2026-12-12, `TLS_MODE=files`, from packages made by `build-bundle.sh`:_ two packages were built (the earlier and the current version) with a throwaway signing key, and their checksums verified. An installation from the first one came up healthy and accepted a licence signed with that key, so a key built into the images works; the proxy served exactly the supplied certificate and its HTTP redirect kept the non-standard port. `backup.sh --passphrase-file` encrypted the database dump and the file and proxy archives; after the volumes were emptied, `restore.sh` with the passphrase brought back the database, the file store and the data, and with a wrong passphrase it stopped with a non-zero status and left the database empty, so the right one then worked. `upgrade.sh` then moved the installation to the second package, applying a real migration (19 to 20 migrations), and the data survived.

**Not verified:** a Linux server, `TLS_MODE=acme`, and the on-premises screens in a browser (they were served, not looked at: the test browser does not trust a private or self-signed certificate). The signing key used was a throwaway; no production key exists yet (see `packages/licensing/src/keys.ts`), and `build-bundle.sh` refuses to build without one.

## What changes in on-premises mode

| Area                                 | Hosted (`cloud`, the default)                | On-premises (`onprem`)                                                                                  |
| ------------------------------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| New businesses                       | Anyone registers at `/register`              | `POST /auth/register` answers `404 NOT_AVAILABLE_ON_PREMISES`; `/` and `/register` redirect to `/login` |
| The business                         | Many                                         | One, created on the server by `install.sh`                                                              |
| Features and limits                  | The business's plan                          | The licence                                                                                             |
| May the business change data         | Subscription status                          | Licence state: yes while valid or in its grace period, otherwise read-only                              |
| Plans, invoices, trials, plan change | Available                                    | Routes answer 404; the billing job is not scheduled                                                     |
| Billing page                         | Plan, usage, invoices                        | "Licence & usage": what the licence allows and what is used                                             |
| Platform administrator               | Businesses, plans, billing, usage, audit log | Licence and audit log                                                                                   |

Everything else is the same code path. In particular the checks themselves (`@RequireFeature`, the limit checks, the read-only guard) are not duplicated: they ask one place what the business is entitled to, and in on-premises mode the licence answers.

## Topology

```
                 ports HTTP_PORT, HTTPS_PORT
                          |
                       [caddy] ---------------------------------+
        /api/*, /health/* |        everything else              | /<S3_BUCKET>/*
                       [api:4100]      [web:3000]            [storage:9000]
                          |
        +-----------------+-----------+
   [postgres:5432]   [redis:6379]  [worker] ---> the customer's mail server

   [migrate]       runs on every start, before api and worker: migrations, reference data
   [storage-init]  runs on every start: creates the bucket
```

One host name and one port serve the application, the API and file links, so cookies are first-party and nothing is cross-origin. Only the proxy's two ports are published. The database, Redis and the file store sit on a network with no route outside the host. Containers run with a read-only root filesystem, no Linux capabilities and resource limits.

The images are the same for every customer. The web image is built with `NEXT_PUBLIC_API_URL=same-origin`, so the browser calls the address it was opened at and no customer's address is compiled in; the server side of the web application reaches the API at `API_INTERNAL_URL`. The API signs file links for the public address (`S3_ENDPOINT`) and talks to the store itself over the private network (`S3_INTERNAL_ENDPOINT`).

## Requirements

- A 64-bit Linux server with Docker Engine and Docker Compose v2. 2 CPUs, 4 GB of memory and 20 GB of disk are enough to start; files and backups grow with use.
- Bash, and `gpg` if backups are to be encrypted.
- A name for the server that the users' computers resolve, and a mail server RentFlow may send through.
- A licence file from the supplier.

## For the supplier: building the package

Once, before the first customer build: create the production signing key and put its public half in the code; see [Licensing](../modules/licensing.md#signing-keys). Without it `build-bundle.sh` refuses to build, because such images accept no licence.

```
infrastructure/onprem/build-bundle.sh --version 1.0.0 [--with-third-party]
```

It builds the four images and writes `dist-onprem/rentflow-onprem-<version>.tar.gz`: the scripts, the compose file, the image archive and this guide as `ON-PREMISES.md`. `--with-third-party` adds the proxy, PostgreSQL, Redis and file-store images for a server without internet access. Nothing about a customer is in the package.

To try the stack from a checkout instead, build the images in place:

```
cd infrastructure/onprem
docker compose --env-file .env -f docker-compose.yml -f docker-compose.build.yml build
```

## Installing

Unpack the package on the server and work in `infrastructure/onprem`.

1. `./install.sh` — creates `.env` with new random secrets and stops.
2. Edit `.env`: set every `CHANGE_ME` (`RENTFLOW_VERSION`, `APP_DOMAIN`, `APP_URL`, the mail server) and choose `TLS_MODE`.
3. `./install.sh --licence customer.lic` — loads the images, starts everything, applies the migrations and reference data, asks for the business name, the owner and the administrator, and installs the licence.

Every step can be repeated. To run without questions, set `BUSINESS_NAME`, `OWNER_EMAIL`, `OWNER_PASSWORD`, `PLATFORM_ADMIN_EMAIL` and `PLATFORM_ADMIN_PASSWORD` in the environment; passwords need at least 10 characters and are not written to disk.

Two people come out of this:

- **The owner** signs in and runs the business, like any owner on the hosted service.
- **The administrator of the installation** signs in to see and replace the licence and to read the audit log.

Without a licence the installation starts and people can sign in and look, but nothing can be changed. Install one later on the administrator's Licence page or with `./install.sh --licence FILE`.

### Certificates (`TLS_MODE`)

| Mode       | Certificate                                            | Needs                                                                                                                |
| ---------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `internal` | Issued by the installation's own certificate authority | Nothing. Browsers warn until the users' computers trust the root: `./status.sh --root-certificate rentflow-root.crt` |
| `files`    | Yours: `certs/fullchain.pem` and `certs/privkey.pem`   | A certificate for `APP_DOMAIN`. Replace the files and restart the proxy to renew                                     |
| `acme`     | Let's Encrypt                                          | A public name, ports 80 and 443 reachable from the internet, `ACME_EMAIL`                                            |

Plain HTTP is redirected to `APP_URL`.

## Day to day

| Task          | Command                                                          | Notes                                                                                                                                                             |
| ------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Health        | `./status.sh`                                                    | Exit status 0 only when every service is up and the API reaches its database and queue. Usable as a monitoring check. `https://<name>/health/ready` says the same |
| Backup        | `./backup.sh [--dir PATH] [--keep-days N] [--passphrase-file F]` | Database (one consistent snapshot), every stored file, the proxy's certificates. RentFlow keeps running. Run it from cron                                         |
| Restore       | `./restore.sh --db FILE [--files FILE] [--proxy FILE]`           | Only onto a new, empty installation; it refuses to overwrite. The database is checked against the manifest written at backup time                                 |
| Upgrade       | `./upgrade.sh --version VERSION [--images FILE]`                 | Backs up first, loads the new images, restarts. Migrations run before the application starts                                                                      |
| Logs          | `docker compose --env-file .env logs -f api`                     | JSON lines; rotated at 10 MB, five files per service                                                                                                              |
| A new licence | Administrator's Licence page, or `./install.sh --licence FILE`   | Takes effect within a minute; no restart                                                                                                                          |

The backup does not contain `.env`. Keep a copy of it with the server's own backup; without it a restore still works with a newly generated `.env` (everyone signs in again). A backup kept only on the server does not survive the server. The licence is in the database and therefore in the backup.

Going back after an upgrade means restoring the backup `upgrade.sh` took and setting the old version; migrations only go forward.

The backup `upgrade.sh` takes is encrypted only when `BACKUP_PASSPHRASE_FILE` is set in its environment. `--passphrase-file` encrypts the dump and the archives; the `.manifest` (row counts, no row data) and `.roles.sql` (no passwords) beside the dump stay readable.

A second installation on the same server needs its own directory, its own `.env` with other ports, and `RENTFLOW_PROJECT=<name>` in the environment of every script.

## Not here

- **High availability.** One container per service on one server. An upgrade or a restart interrupts service for a minute or so.
- **Custom domains for the public booking site.** The proxy serves one name. The booking site is reachable under it (`https://<name>/<business>`) when the licence includes `public_site`.
- **Monitoring and alerting** beyond `status.sh` and the health endpoints.
- **Malware scanning of uploads, multi-factor authentication** and the other open items in the [audit report](../testing/audit-report.md); they apply here as they do to the hosted service.
- **Online payment gateways** need outbound internet access and are not configured by this package.
