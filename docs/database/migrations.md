# Migrations

Schema, migrations, and the generated client live in `packages/database`.

## Commands

| Command            | Use                                                                 |
| ------------------ | ------------------------------------------------------------------- |
| `pnpm db:migrate`  | Development: create a migration from schema changes and apply it    |
| `pnpm db:deploy`   | CI, staging, production: apply pending migrations, never create any |
| `pnpm db:generate` | Regenerate the Prisma client (runs automatically before builds)     |

All of them connect with `DATABASE_MIGRATION_URL` as `rentflow_migrator`.

## Writing a migration

1. Edit `packages/database/prisma/schema.prisma`.
2. Create the migration without applying it:

   ```sh
   pnpm --filter @rentflow/database exec prisma migrate dev --name <description> --create-only
   ```

3. Open the generated `migration.sql` and add what Prisma cannot express. This is required, not optional, for every tenant-owned table:
   - `ENABLE` and `FORCE ROW LEVEL SECURITY` plus the `tenant_isolation` policy;
   - `UNIQUE (tenant_id, id)` and composite foreign keys;
   - exclusion constraints, check constraints, partial indexes, range columns.
4. Apply it: `pnpm db:migrate`.
5. Commit the schema and the migration together.

Never edit a migration that has been applied anywhere other than your own machine. Write a new one.

## What the initial migration does

`20261209004828_init`:

- installs `btree_gist`, `pg_trgm`, `citext`;
- revokes `CREATE` on schema `public` from `PUBLIC`;
- grants `USAGE` on the schema to the two runtime roles;
- sets default privileges so that tables and sequences created by later migrations are usable by the runtime roles without per-table grants;
- creates `platform_settings` and removes write access to it from `rentflow_app`. The SaaS migration later revokes the rest, so `rentflow_app` cannot read it either.

## Prerequisite: roles

Roles are cluster-level and are not created by migrations. Locally and in CI they come from `infrastructure/docker/postgres/init-roles.sh`. On a managed database, run the equivalent statements once with an administrative account before the first `db:deploy`.

## Reproducibility

`pnpm db:deploy` against an empty `rentflow` database produces the complete schema. CI does exactly this on every run.
