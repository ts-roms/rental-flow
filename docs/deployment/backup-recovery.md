# Backup and recovery

Phase 12. Two scripts, `infrastructure/scripts/backup.sh` and `infrastructure/scripts/restore.sh`, with a shared description of the database in `infrastructure/scripts/lib/manifest.sql`. A restore was performed and verified on 2026-12-10; the record is [at the end](#record-of-the-restore-performed-on-2026-12-10).

## What is not here yet

- **Point-in-time recovery.** These scripts take logical dumps. Recovering to an arbitrary moment needs continuous WAL archiving (pgBackRest, WAL-G, Barman) or a managed PostgreSQL service that provides it. Neither is set up.
- **Scheduling and off-site copies.** `backup.sh` writes to a local directory and prunes it. Running it on a timer and copying the result to another location are left to the operator; examples are below.
- **A tested copy of the object store.** `backup.sh --objects` calls `aws s3 sync`. The AWS CLI was not available where this was written, so that option has never been run.
- **A rehearsed cut-over.** Restores were made into scratch databases and verified there. Switching a running application to a restored database was not rehearsed.
- **Restores at production size.** The largest database restored was 223 MB.
- **A restore drill in CI.** Proposed, not added.
- **Monitoring of backup success.** The script exits non-zero on failure; nothing watches for that yet.

## What is backed up

| Data                                                                    | Where it lives      | Covered by                                                                                                          |
| ----------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Everything in the `rentflow` database                                   | PostgreSQL          | `backup.sh`                                                                                                         |
| Files: agreements, inspection photographs, customer documents, pictures | The S3 bucket       | Bucket versioning and replication at the provider; or `backup.sh --objects` (untested)                              |
| Role names and attributes (no passwords)                                | PostgreSQL cluster  | `*.roles.sql`, for reference; `restore.sh --create-roles` recreates the three application roles                     |
| Role passwords, signing secrets, storage keys                           | The env file        | **Not backed up here.** Keep them in a secret manager                                                               |
| Job queues, schedules, rate-limit counters                              | Redis               | Not backed up. Schedules are registered again when the worker starts; jobs in flight at the moment of loss are gone |
| TLS certificates                                                        | `caddy-data` volume | Not backed up. Caddy requests them again                                                                            |

The database holds only the keys of files, not the files. A database restored without the matching bucket shows documents that cannot be opened.

### What a dump carries and what it does not

A `pg_dump` custom-format archive of this database carries: tables and their rows, sequences and their values, enum types, the three extensions (`btree_gist`, `pg_trgm`, `citext`), all constraints including the two exclusion constraints that prevent double booking, indexes (including `payment_allocations_once`, which exists only in SQL), triggers and functions, `ENABLE` and `FORCE ROW LEVEL SECURITY` and every policy, object ownership, every `GRANT` and `REVOKE` including column-level ones, default privileges, and `_prisma_migrations`, which is an ordinary table.

It does not carry, and `restore.sh` puts back or checks:

| Not in the dump                                                      | What `restore.sh` does                                                                                              |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| The roles (`rentflow_migrator`, `rentflow_app`, `rentflow_platform`) | Refuses to continue if one is missing; creates them with `--create-roles`                                           |
| Role attributes                                                      | Refuses if `rentflow_platform` lacks `BYPASSRLS`, or `rentflow_app` has it or is a superuser                        |
| The database itself and its owner                                    | Creates it owned by `rentflow_migrator`                                                                             |
| Database-level privileges                                            | `REVOKE ALL … FROM PUBLIC`, `GRANT CONNECT` to the two runtime roles, plus any other grant recorded in the manifest |
| Role passwords                                                       | Set from the environment only for roles it creates                                                                  |
| Planner statistics                                                   | Runs `ANALYZE`                                                                                                      |

The server must be PostgreSQL 18 or newer, because 81 column defaults call `uuidv7()`.

### Which role takes the backup

Tenant tables have `FORCE ROW LEVEL SECURITY`, which changes what `pg_dump` can do. Observed on the development database:

| Dump taken as                                            | Result                                                                                     |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `rentflow_migrator` (owns the tables)                    | Fails: `query would be affected by row-level security policy`                              |
| `rentflow_migrator` with `--enable-row-security`         | **Succeeds and is wrong**: 2.3 MB instead of 17.6 MB. Every tenant row is silently missing |
| `rentflow_platform` (`BYPASSRLS`)                        | Fails: `permission denied for table _prisma_migrations`                                    |
| A superuser                                              | Complete                                                                                   |
| A dedicated role with `BYPASSRLS` and `pg_read_all_data` | Complete                                                                                   |

`backup.sh` never passes `--enable-row-security` and stops before dumping if the connecting role is neither a superuser nor `BYPASSRLS`.

Where PostgreSQL is a container, `PG_CONTAINER` makes the scripts use the container's own superuser over its local socket; no password is involved. For a managed database create a role for the purpose:

```sql
CREATE ROLE rentflow_backup LOGIN BYPASSRLS PASSWORD '…';
GRANT pg_read_all_data TO rentflow_backup;
GRANT CONNECT ON DATABASE rentflow TO rentflow_backup;
```

This recipe was tested on the development server with a temporary role. Whether a given managed service lets its administrator create a `BYPASSRLS` role was not.

### Consistency

`backup.sh` opens a repeatable-read transaction, exports its snapshot, has `pg_dump` read from that snapshot, and computes the manifest in the same transaction. The manifest therefore describes exactly the data in the dump even while the application is writing. This mattered in practice: the development database gained rows in 36 tables in the minutes between the recorded backup and the comparison with the live database.

The manifest is a text file of facts, one per line: the exact row count of every table, sequence values, every column, constraint, index, trigger, function, policy and row-level-security switch (definitions as hashes), ownership, every privilege, the extensions, and every row of `_prisma_migrations`. It contains table names and counts but no row data, and is not encrypted.

### Encryption

Optional, with GnuPG, applied to the stream before it reaches the disk:

- `--gpg-recipient <key>` encrypts to a public key. The backup host then holds nothing that can decrypt its own backups. Preferred.
- `--passphrase-file <path>` encrypts symmetrically with AES-256.

GnuPG was chosen because it is already present on common Linux distributions and in Git for Windows, and its format is authenticated. `age` would have to be installed everywhere; `openssl enc` does not authenticate what it encrypts. The key or passphrase must be stored somewhere that survives the loss of the host, or the backups are useless.

## Commands

Both scripts reach PostgreSQL in one of two ways (`infrastructure/scripts/lib/common.sh`):

- **Through a container**: set `PG_CONTAINER` to the PostgreSQL container. The tools inside it are used, so versions always match. This also works from Git Bash on Windows, which is how the scripts were developed.
- **Directly**: `pg_dump`, `pg_restore` and `psql` from `PATH`, at the server's major version or newer, with the standard `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD` or `PGPASSFILE`, `PGSSLMODE`. Passwords are never put on a command line.

Both ways were run. `--env-file <path>` loads variables from a file without printing them.

### Back up

```sh
# Staging (PostgreSQL in the compose stack)
PG_CONTAINER=$(docker compose --env-file infrastructure/deployment/.env.staging \
    -f infrastructure/deployment/docker-compose.yml \
    -f infrastructure/deployment/docker-compose.staging.yml ps -q postgres) \
  infrastructure/scripts/backup.sh --dir /var/backups/rentflow \
    --gpg-recipient backup@example.com --keep-days 14

# Local development
PG_CONTAINER=rentflow-postgres-1 infrastructure/scripts/backup.sh --dir ./backups

# Managed PostgreSQL (direct), with ~/.pgpass holding the password
PGHOST=db.internal.example.com PGUSER=rentflow_backup PGSSLMODE=require \
  infrastructure/scripts/backup.sh --dir /var/backups/rentflow \
    --gpg-recipient backup@example.com --keep-days 14
```

Each run writes four files named `rentflow-<database>-<UTC time>`: `.dump` or `.dump.gpg`, `.manifest`, `.roles.sql`, `.sha256`. The dump is written under a temporary name and renamed only after it has been read back and found to hold data for every table. Any failure exits non-zero and leaves no file under a final name. `--keep-days N` then deletes this script's files older than N days from the directory.

### Restore

```sh
# Into a new database on a server that already has the roles
PG_CONTAINER=<postgres container> infrastructure/scripts/restore.sh \
  --file /var/backups/rentflow/rentflow-rentflow-<time>.dump.gpg \
  --target rentflow_restored

# Onto a new, empty server: also create the three roles
DB_MIGRATOR_PASSWORD=… DB_APP_PASSWORD=… DB_PLATFORM_PASSWORD=… \
PG_CONTAINER=<postgres container> infrastructure/scripts/restore.sh \
  --file <dump> --target rentflow --create-roles

# Check an existing database against a manifest, changing nothing
PG_CONTAINER=<postgres container> infrastructure/scripts/restore.sh \
  --verify-only --target rentflow_restored --manifest <file>.manifest
```

What it does, in order:

1. Checks the file against its `.sha256`.
2. Checks the server version and the three roles and their attributes.
3. Creates the target database, or accepts an existing one only if it is empty and owned by `rentflow_migrator`. **It never drops or overwrites anything.**
4. Restores as `rentflow_migrator` in a single transaction, stopping at the first error, so a failed restore leaves an empty database. With `--jobs N` (direct mode only) table data is loaded in parallel and everything after it in one transaction; a restore that parallelises everything fails here, because row-level security can be forced on a table before its foreign keys are validated.
5. Runs `ANALYZE`.
6. Computes the manifest of the restored database and compares it, line by line, with the one written at backup time.
7. Connects as `rentflow_app` and checks that row-level security holds: with no tenant set, zero rows; with a tenant set, that tenant's rows and no others.
8. Exits non-zero if anything differs, leaving the database in place for inspection.

### After a restore

Not rehearsed; this is the intended sequence:

1. Set the role passwords if the roles were created by hand (`ALTER ROLE … PASSWORD`).
2. Stop the API and worker. Point them at the restored database, either by renaming (`ALTER DATABASE rentflow RENAME TO rentflow_damaged; ALTER DATABASE rentflow_restored RENAME TO rentflow;`) or by changing the connection URLs.
3. Start the stack. The `migrate` job applies any migration newer than the backup.
4. Restore the bucket to the same moment if files were lost too.
5. Check `/health/ready`, sign in, open a document.

## Schedule and retention

A recommendation, not something that is running:

| What                         | How often                                            | Keep                                  |
| ---------------------------- | ---------------------------------------------------- | ------------------------------------- |
| `backup.sh`                  | Daily, at the quietest hour; and before every deploy | 14 daily locally; 12 monthly off-site |
| Copy to another location     | After every backup                                   | As above                              |
| Provider's PITR (production) | Continuous                                           | 7 to 14 days                          |
| Bucket versioning            | Continuous                                           | Old versions 30 days                  |
| Restore drill                | Monthly, and after any migration that adds tables    | The output of `restore.sh`            |

```cron
# 02:15 Manila time (18:15 UTC), on the staging host
15 18 * * * cd /srv/rentflow && PG_CONTAINER=$(docker ps -qf name=rentflow-staging-postgres) infrastructure/scripts/backup.sh --dir /var/backups/rentflow --gpg-recipient backup@example.com --keep-days 14 >> /var/log/rentflow-backup.log 2>&1
```

How long personal data may be kept in backups is a Data Privacy Act question for the retention policy, not something these numbers settle.

## Recovery objectives this setup can support

- **RPO (how much can be lost).** With only these scripts: everything since the last successful dump, so up to 24 hours on a daily schedule, less if run more often. A dump is cheap at the current size (3 to 7 seconds), so hourly is practical for now. Anything better than the dump interval needs WAL archiving or a managed service with point-in-time recovery, which typically brings the loss down to minutes.
- **RTO (how long recovery takes).** The database part measured here took 8 to 14 seconds to restore and under 30 seconds including verification, for a 223 MB database with about one million rows. That figure will grow with the data, roughly in proportion, and has not been measured at larger sizes. The rest of a real recovery is not measured at all: noticing the problem, deciding to restore, providing a server, fetching and decrypting the backup, setting passwords, redeploying and checking. Plan for hours until a full drill says otherwise.

## Record of the restore performed on 2026-12-10

Source: the development database `rentflow` in container `rentflow-postgres-1` (PostgreSQL 18.7), 223 MB on disk, in use by other work at the time. Target: a new database `rentflow_restore_check` in the same container. Machine: a Windows development laptop running Docker Desktop, with image builds running at the same time, so the timings are on the slow side.

| Step          | Result                                                                                               |
| ------------- | ---------------------------------------------------------------------------------------------------- |
| Backup        | `backup.sh` as the container's superuser, passphrase-encrypted, started 03:46:47 UTC                 |
| Dump size     | 17,465,263 bytes encrypted (an unencrypted dump an hour earlier in the day's work: 17,866,037 bytes) |
| Backup time   | 3 s for `pg_dump`; 7 s for the whole script including manifest, read-back and roles                  |
| Restore time  | 13 s for `pg_restore`, 5 s for `ANALYZE`; 28.2 s for the whole script including verification         |
| Restored size | 203 MB on disk                                                                                       |

Verification by `restore.sh` against the manifest from the backup's snapshot: **all 3,220 facts match.**

| Compared                                                             | Backup                       | Restored                     |
| -------------------------------------------------------------------- | ---------------------------- | ---------------------------- |
| Tables                                                               | 88                           | 88                           |
| Rows, all tables (each table compared individually)                  | 1,033,229                    | 1,033,229                    |
| Tables with row-level security enabled                               | 78                           | 78                           |
| Of those, forced                                                     | 77                           | 77                           |
| Policies                                                             | 78                           | 78                           |
| Constraints                                                          | 1,162                        | 1,162                        |
| — check / foreign key / not null / primary key / trigger / exclusion | 134 / 175 / 762 / 88 / 1 / 2 | 134 / 175 / 762 / 88 / 1 / 2 |
| Indexes                                                              | 331                          | 331                          |
| Triggers                                                             | 18                           | 18                           |
| Functions                                                            | 9                            | 9                            |
| Table and sequence grants / column grants                            | 255 / 9                      | 255 / 9                      |
| `_prisma_migrations` rows                                            | 15                           | 15                           |

Checked again with queries that do not go through `restore.sh`:

- Row counts recounted in the restored copy: identical to the manifest for all 88 tables (86 of them non-empty; the largest, `role_permissions`, 833,500 rows).
- Against the live source at that moment: the names of forced-RLS tables, the full text of every policy, every constraint definition, every index definition, and every column of `_prisma_migrations` were identical. Live row counts had already moved on in 36 tables, which is the application being used, not a restore error.
- Both exclusion constraints present: `booking_allocations_no_asset_overlap`, `booking_allocations_no_resource_overlap`. Extensions: `btree_gist` 1.8, `citext` 1.8, `pg_trgm` 1.6. `payment_allocations_once` present.
- `prisma migrate status` pointed at the restored database: "14 migrations found … Database schema is up to date!" (The fifteenth row in the table is an earlier attempt at one migration, marked rolled back, carried over faithfully.)

Row-level security, with a real password login as `rentflow_app` over TCP to the restored copy (not a superuser, no `BYPASSRLS`):

| Session state                                                                            | `tenants` | `bookings` | `customers` | `assets` | `payments` | `audit_logs` | `role_permissions`     |
| ---------------------------------------------------------------------------------------- | --------- | ---------- | ----------- | -------- | ---------- | ------------ | ---------------------- |
| No tenant set                                                                            | 0         | 0          | 0           | 0        | 0          | 0            | 0                      |
| `app.tenant_id` set, as the application sets it (`set_config(…, true)` in a transaction) | 1         | 9 of 2,215 | 5           | 7        | —          | —            | one tenant's rows only |
| After that transaction ends                                                              | —         | 0          | —           | —        | —          | —            | —                      |

The counts with a tenant set equal that tenant's counts as seen by a superuser, with no row of another tenant among them. An `UPDATE` aimed at another tenant's customers changed nothing, and an `INSERT` for another tenant was refused by the policy.

Also run the same day:

| Test                                                                                                                                                                             | Outcome                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Restore onto a new, empty PostgreSQL 18 server with `--create-roles`                                                                                                             | Roles and database created; all 3,220 facts match; row-level security holds |
| Backup and restore in direct mode (client tools 18.4 on the host, password from the environment)                                                                                 | Verified                                                                    |
| `--jobs 4`                                                                                                                                                                       | Verified after the two-pass change described above                          |
| Backup taken by a temporary role with `BYPASSRLS` and `pg_read_all_data`                                                                                                         | Verified                                                                    |
| Backup attempted as `rentflow_migrator`                                                                                                                                          | Refused by the script before dumping                                        |
| Restore with the wrong passphrase                                                                                                                                                | Failed, target database left empty                                          |
| Restore into a database that already holds tables, and into `rentflow` itself                                                                                                    | Refused                                                                     |
| A restored copy damaged on purpose (one policy dropped, `FORCE` removed from one table, an exclusion constraint dropped, rows deleted from two tables, a database grant revoked) | Verification failed and listed each of the differences                      |
| Backup and restore of a freshly migrated database in the staging trial stack                                                                                                     | Verified                                                                    |

All scratch databases, the scratch server and the temporary role were removed afterwards.

### Migrations from zero

The same day, every migration was applied with `prisma migrate deploy` to a new empty database created as CI creates it (owner `rentflow_migrator`, the three roles already present). `pg_dump --schema-only` of that database and of the development database were identical in all 4,129 lines, apart from the random token `pg_dump` 18 writes at the top and bottom of every dump. The manifests' 3,113 schema facts were identical too. The only difference between the two databases' migration history is the rolled-back attempt mentioned above, which exists in development and not in a database built from zero.
