#!/usr/bin/env bash
# Restores a RentFlow backup into a new or empty database and verifies it.
#
#   infrastructure/scripts/restore.sh --file <dump> --target <database> [options]
#
# It never drops or overwrites anything: the target database is created when it
# does not exist, and refused when it exists and already holds tables.
#
# Options:
#   --file PATH            the .dump or .dump.gpg written by backup.sh
#   --target NAME          database to restore into
#   --manifest PATH        manifest to verify against (default: next to the dump)
#   --passphrase-file PATH BACKUP_PASSPHRASE_FILE  for a passphrase-encrypted dump
#   --create-roles         create missing roles; needs DB_MIGRATOR_PASSWORD,
#                          DB_APP_PASSWORD and DB_PLATFORM_PASSWORD in the environment
#   --env-file PATH        read variables from a file; never printed
#   --jobs N               load table data with N parallel jobs; needs local client
#                          tools, not PG_CONTAINER (default 1: one transaction,
#                          so a failed restore leaves nothing behind)
#   --no-verify            skip the comparison and the row-level security check
#   --verify-only          do not restore; check an existing database against
#                          the manifest (needs --target and --manifest or --file)
#   --help
#
# What a pg_dump archive carries, and what this script adds around it:
#
#   carried by the dump                       recreated here, before the restore
#   ----------------------------------------  ----------------------------------
#   tables, data, sequences, enum types       the three roles (checked; created
#   extensions (btree_gist, pg_trgm, citext)  with --create-roles) and their
#   constraints incl. exclusion constraints   attributes: rentflow_platform has
#   indexes, triggers, functions              BYPASSRLS, rentflow_app has not
#   ENABLE/FORCE ROW LEVEL SECURITY, policies the database itself, owned by
#   object owners and GRANT/REVOKE            rentflow_migrator
#   default privileges                        REVOKE ALL ON DATABASE FROM PUBLIC,
#   _prisma_migrations (an ordinary table)    GRANT CONNECT to the runtime roles
#
# Not restored by anything here: role passwords (set them again), other
# databases, server configuration, and the object store.
#
# The server must be PostgreSQL 18 or newer: column defaults use uuidv7().
#
# Connect as a superuser (PG_CONTAINER does this through the container's
# socket), or directly as rentflow_migrator when the roles and the empty
# database already exist. See lib/common.sh for connection settings.

set -Eeuo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib/common.sh
. "$SCRIPT_DIR/lib/common.sh"

usage() { sed -n '2,/^$/p' "$0" | sed 's/^# \{0,1\}//'; }

file='' target='' manifest='' create_roles='' jobs=1 verify=1 verify_only='' env_file=''
passphrase_file=${BACKUP_PASSPHRASE_FILE:-}
while [ $# -gt 0 ]; do
  case $1 in
    --file) file=$2; shift 2 ;;
    --target) target=$2; shift 2 ;;
    --manifest) manifest=$2; shift 2 ;;
    --passphrase-file) passphrase_file=$2; shift 2 ;;
    --create-roles) create_roles=1; shift ;;
    --env-file) env_file=$2; shift 2 ;;
    --jobs) jobs=$2; shift 2 ;;
    --no-verify) verify=''; shift ;;
    --verify-only) verify_only=1; shift ;;
    --help | -h) usage; exit 0 ;;
    *) die "unknown option: $1 (try --help)" ;;
  esac
done

[ -n "$env_file" ] && load_env_file "$env_file"
[ -n "$target" ] || die "--target is required"
if [ -z "$verify_only" ]; then
  [ -n "$file" ] || die "--file is required"
  [ -r "$file" ] || die "cannot read $file"
else
  [ -n "$file$manifest" ] || die "--verify-only needs --manifest or --file"
fi
case $target in *[!a-z0-9_]* | [0-9]*) die "target must be lower-case letters, digits and underscores" ;; esac
case $target in postgres | template0 | template1) die "refusing to restore into '$target'" ;; esac
case $jobs in *[!0-9]* | '' | 0) die "--jobs must be a positive whole number" ;; esac

encrypted=''
case $file in *.gpg) encrypted=1; need gpg ;; esac
base=${file%.gpg}
base=${base%.dump}
[ -n "$manifest" ] || manifest="$base.manifest"

check_pg_access
export PGAPPNAME=rentflow-restore
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

decrypt() {
  if [ -z "$encrypted" ]; then
    cat "$file"
  elif [ -n "$passphrase_file" ]; then
    gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$passphrase_file" --decrypt "$file"
  else
    gpg --batch --quiet --decrypt "$file"
  fi
}

admin_sql() { PGDATABASE=${PGADMIN_DATABASE:-postgres} pg_sql "$@"; }
target_sql() { PGDATABASE=$target pg_sql "$@"; }

if [ -z "$verify_only" ]; then
# --- 1. The file ---------------------------------------------------------------
if [ -r "$base.sha256" ]; then
  expected=$(cut -d' ' -f1 <"$base.sha256")
  [ "$(sha256_of "$file")" = "$expected" ] || die "checksum mismatch: $file is not the file that was backed up"
  log "checksum matches"
else
  log "no .sha256 next to the dump: checksum not checked"
fi

# --- 2. Roles ------------------------------------------------------------------
session_user=$(admin_sql -c 'SELECT session_user') || die "cannot connect to PostgreSQL"
is_super=$(admin_sql -c "SELECT rolsuper FROM pg_roles WHERE rolname = session_user")
version=$(admin_sql -c "SELECT current_setting('server_version_num')::int / 10000")
[ "$version" -ge 18 ] || die "PostgreSQL 18 or newer is required (this server is $version)"

missing=$(admin_sql -c "SELECT string_agg(r, ' ') FROM unnest(ARRAY['rentflow_migrator','rentflow_app','rentflow_platform']) r WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r)")
if [ -n "$missing" ]; then
  [ -n "$create_roles" ] || die "roles missing: $missing (run again with --create-roles, or create them as in infrastructure/docker/postgres/init-roles.sh)"
  : "${DB_MIGRATOR_PASSWORD:?needed to create rentflow_migrator}"
  : "${DB_APP_PASSWORD:?needed to create rentflow_app}"
  : "${DB_PLATFORM_PASSWORD:?needed to create rentflow_platform}"
  log "creating roles: $missing"
  # Passwords travel on standard input, never on a command line.
  {
    printf '\\set migrator_password %s\n' "'$(printf %s "$DB_MIGRATOR_PASSWORD" | sed "s/'/''/g")'"
    printf '\\set app_password %s\n' "'$(printf %s "$DB_APP_PASSWORD" | sed "s/'/''/g")'"
    printf '\\set platform_password %s\n' "'$(printf %s "$DB_PLATFORM_PASSWORD" | sed "s/'/''/g")'"
    cat <<'SQL'
SELECT NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rentflow_migrator') AS need_migrator,
       NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rentflow_app') AS need_app,
       NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rentflow_platform') AS need_platform \gset
\if :need_migrator
CREATE ROLE rentflow_migrator LOGIN CREATEDB PASSWORD :'migrator_password';
\endif
\if :need_app
CREATE ROLE rentflow_app LOGIN PASSWORD :'app_password';
\endif
\if :need_platform
CREATE ROLE rentflow_platform LOGIN BYPASSRLS PASSWORD :'platform_password';
\endif
SQL
  } | admin_sql -f - >/dev/null
fi

bad=$(admin_sql -c "
  SELECT string_agg(problem, '; ') FROM (
    SELECT 'rentflow_platform lacks BYPASSRLS' AS problem FROM pg_roles WHERE rolname = 'rentflow_platform' AND NOT rolbypassrls
    UNION ALL SELECT 'rentflow_app must not have BYPASSRLS or SUPERUSER' FROM pg_roles WHERE rolname = 'rentflow_app' AND (rolbypassrls OR rolsuper)
    UNION ALL SELECT 'rentflow_migrator must not be a superuser' FROM pg_roles WHERE rolname = 'rentflow_migrator' AND rolsuper
  ) p")
[ -z "$bad" ] || die "role attributes are wrong: $bad"

# --- 3. The database -----------------------------------------------------------
exists=$(admin_sql -c "SELECT count(*) FROM pg_database WHERE datname = '$target'")
if [ "$exists" = 0 ]; then
  log "creating database '$target'"
  if [ "$session_user" = rentflow_migrator ]; then
    admin_sql -c "CREATE DATABASE \"$target\""
  else
    admin_sql -c "CREATE DATABASE \"$target\" OWNER rentflow_migrator"
  fi
else
  tables=$(target_sql -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND c.relkind IN ('r','p','v','m','S')")
  [ "$tables" = 0 ] || die "database '$target' is not empty ($tables relations); restore into a new name"
  owner=$(admin_sql -c "SELECT datdba::regrole FROM pg_database WHERE datname = '$target'")
  [ "$owner" = rentflow_migrator ] || die "database '$target' is owned by $owner, not rentflow_migrator"
  log "database '$target' exists and is empty"
fi
# Database-level privileges are not part of a dump.
admin_sql -c "REVOKE ALL ON DATABASE \"$target\" FROM PUBLIC" \
  -c "GRANT CONNECT ON DATABASE \"$target\" TO rentflow_app, rentflow_platform"
# Any further database-level grants the source had (a backup role, for example)
# are listed in the manifest; give them again to the roles that exist here.
if [ -r "$manifest" ]; then
  while IFS='|' read -r _ role privileges; do
    case $role in PUBLIC | rentflow_migrator | rentflow_app | rentflow_platform | *[!a-z0-9_]* | '') continue ;; esac
    case $privileges in *[!A-Z,]* | '') continue ;; esac
    if [ "$(admin_sql -c "SELECT count(*) FROM pg_roles WHERE rolname = '$role'")" = 1 ]; then
      admin_sql -c "GRANT $privileges ON DATABASE \"$target\" TO \"$role\""
      log "granted $privileges on the database to $role, as in the backup"
    else
      log "WARNING: role '$role' had $privileges on the source database but does not exist here"
    fi
  done < <(grep '^database_grant|' "$manifest" | tr -d '\r')
fi

# --- 4. Restore ----------------------------------------------------------------
restore_args=(--dbname="$target" --exit-on-error)
# Objects are created as the schema owner, exactly as migrations create them.
[ "$session_user" = rentflow_migrator ] || restore_args+=(--role=rentflow_migrator)

log "restoring into '$target'"
started=$(now_seconds)
if [ "$jobs" -gt 1 ]; then
  # Parallel restore needs a seekable file, so it cannot read from a pipe.
  [ -z "${PG_CONTAINER:-}" ] || die "--jobs above 1 is not available with PG_CONTAINER"
  decrypt >"$work/restore.dump"
  # Two passes. Only the table data is loaded in parallel. Everything after it
  # (indexes, constraints, then FORCE ROW LEVEL SECURITY and policies) runs in
  # archive order in one transaction: a fully parallel restore can force
  # row-level security on a table before its foreign keys are validated, and
  # that validation, running as the table owner, is then refused.
  pg pg_restore "${restore_args[@]}" --section=pre-data --section=data --jobs="$jobs" "$work/restore.dump"
  pg pg_restore "${restore_args[@]}" --section=post-data --single-transaction "$work/restore.dump"
else
  decrypt | pg pg_restore "${restore_args[@]}" --single-transaction
fi
restore_seconds=$(($(now_seconds) - started))
log "restore finished in ${restore_seconds}s"

# Planner statistics are not relied on from the dump; rebuild them.
started=$(now_seconds)
target_sql -c 'ANALYZE'
log "ANALYZE finished in $(($(now_seconds) - started))s"

[ -n "$verify" ] || { log "verification skipped (--no-verify)"; exit 0; }
fi

# --- 5. Verify against the manifest ----------------------------------------------
target_sql -f - <"$SCRIPT_DIR/lib/manifest.sql" | tr -d '\r' >"$work/restored.manifest"
grep -q '^info|bypasses_rls|true' "$work/restored.manifest" ||
  die "the connecting role does not bypass row-level security, so row counts cannot be checked"

failed=''
if [ -r "$manifest" ]; then
  manifest_facts "$manifest" >"$work/expected"
  manifest_facts "$work/restored.manifest" >"$work/actual"
  if diff "$work/expected" "$work/actual" >"$work/diff"; then
    log "manifest: all $(wc -l <"$work/expected" | tr -d '[:space:]') facts match"
  else
    failed=1
    log "manifest: $(grep -c '^[<>]' "$work/diff") differing lines ('<' backup, '>' restored):"
    head -n 40 "$work/diff" >&2
  fi
  for kind in rows rls policy constraint index trigger function grant column_grant migration; do
    log "  $kind: $(grep -c "^$kind|" "$work/actual") restored, $(grep -c "^$kind|" "$work/expected") in backup"
  done
  log "  rows in all tables: $(grep '^rows|' "$work/actual" | awk -F'|' '{s+=$3} END {print s+0}') restored, $(grep '^rows|' "$work/expected" | awk -F'|' '{s+=$3} END {print s+0}') in backup"
  log "  forced row-level security: $(grep -c '^rls|.*forced=true' "$work/actual") tables restored, $(grep -c '^rls|.*forced=true' "$work/expected") in backup"
  log "  exclusion constraints: $(grep -c '^constraint|.*|x|' "$work/actual") restored, $(grep -c '^constraint|.*|x|' "$work/expected") in backup"
else
  failed=1
  log "manifest $manifest not found: nothing to compare against"
fi

# --- 6. Row-level security must really hold --------------------------------------
# As rentflow_app: no tenant set -> no tenant rows; a tenant set -> that tenant's
# rows only. Uses the forced-RLS table with a tenant_id column that has most rows.
rls_report=$(target_sql -f - <<'SQL'
SELECT c.relname AS tbl
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relforcerowsecurity
  AND has_table_privilege('rentflow_app', c.oid, 'SELECT')
ORDER BY c.reltuples DESC, c.relname LIMIT 1 \gset
SELECT count(*) AS total, count(DISTINCT tenant_id) AS tenants FROM public.:"tbl" \gset
SELECT tenant_id AS tenant, count(*) AS own FROM public.:"tbl" GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 1 \gset
SET ROLE rentflow_app;
SELECT count(*) AS seen_unset FROM public.:"tbl" \gset
BEGIN;
SELECT set_config('app.tenant_id', :'tenant', true) \gset ignored_
SELECT count(*) AS seen_set, count(*) FILTER (WHERE tenant_id::text <> :'tenant') AS foreign_rows FROM public.:"tbl" \gset
COMMIT;
RESET ROLE;
SELECT format('table=%s total=%s tenants=%s unset=%s own=%s seen=%s foreign=%s',
              :'tbl', :total, :tenants, :seen_unset, :own, :seen_set, :foreign_rows);
SQL
) || rls_report=''
tenant_count=$(grep '^rows|public.tenants|' "$work/restored.manifest" | cut -d'|' -f3)
if [ "${tenant_count:-0}" = 0 ]; then
  # A database with no businesses yet has nothing to isolate; say so, do not fail.
  log "row-level security: not exercised, the database holds no tenants (policies were still compared above)"
elif [ -z "$rls_report" ]; then
  failed=1
  log "row-level security: check could not run (the role cannot SET ROLE rentflow_app, or no tenant-owned rows)"
else
  log "row-level security as rentflow_app: $rls_report"
  rls_unset='' rls_own=0 rls_seen='' rls_foreign='' rls_total=''
  for pair in $rls_report; do
    case $pair in
      unset=*) rls_unset=${pair#*=} ;;
      own=*) rls_own=${pair#*=} ;;
      seen=*) rls_seen=${pair#*=} ;;
      foreign=*) rls_foreign=${pair#*=} ;;
      total=*) rls_total=${pair#*=} ;;
    esac
  done
  if [ "$rls_unset" = 0 ] && [ "$rls_foreign" = 0 ] && [ "$rls_seen" = "$rls_own" ] && [ "$rls_own" -gt 0 ]; then
    log "row-level security: holds (no tenant set: 0 rows; tenant set: $rls_seen of $rls_total rows, all its own)"
  else
    failed=1
    log "row-level security: FAILED"
  fi
fi

[ -z "$failed" ] || die "verification FAILED for '$target' (the database was left in place for inspection)"
log "restore of '$target' verified"
