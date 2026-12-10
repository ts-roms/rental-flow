#!/usr/bin/env bash
# Backs up the RentFlow PostgreSQL database, and optionally the object store.
#
#   infrastructure/scripts/backup.sh [options]
#
# Produces, in the backup directory:
#   rentflow-<db>-<UTC time>.dump[.gpg]   pg_dump custom format, optionally encrypted
#   rentflow-<db>-<UTC time>.manifest     row counts and schema facts, from the same
#                                         snapshot as the dump; restore.sh checks a
#                                         restore against it
#   rentflow-<db>-<UTC time>.roles.sql    the cluster's roles, without passwords,
#                                         for reference
#   rentflow-<db>-<UTC time>.sha256       checksum of the dump file
#
# Options (each also has an environment variable):
#   --database NAME        PGDATABASE          database to dump (default: rentflow)
#   --dir PATH             BACKUP_DIR          where backups go (default: ./backups)
#   --env-file PATH        BACKUP_ENV_FILE     read variables from a file; never printed
#   --keep-days N          BACKUP_KEEP_DAYS    after a successful backup, delete this
#                                              script's files older than N days
#   --gpg-recipient ID     BACKUP_GPG_RECIPIENT    encrypt to a public key
#   --passphrase-file PATH BACKUP_PASSPHRASE_FILE  encrypt with a passphrase (AES-256)
#   --objects              BACKUP_OBJECTS=1    also copy the S3 bucket (needs the aws CLI
#                                              and the S3_* variables)
#   --help
#
# Which role. The dump must be taken by a role that sees every row. Tenant
# tables have FORCE ROW LEVEL SECURITY, so:
#   - rentflow_migrator (the owner) is refused by pg_dump;
#   - rentflow_platform bypasses RLS but may not read _prisma_migrations;
#   - with --enable-row-security pg_dump succeeds and silently leaves out every
#     tenant row. This script never passes that flag and refuses a role that
#     neither is a superuser nor has BYPASSRLS.
# Use the container's superuser (PG_CONTAINER), a managed service's
# administrator, or a dedicated role:
#   CREATE ROLE rentflow_backup LOGIN BYPASSRLS PASSWORD '...';
#   GRANT pg_read_all_data TO rentflow_backup;
#   GRANT CONNECT ON DATABASE rentflow TO rentflow_backup;
#
# Connection: see lib/common.sh (PG_CONTAINER, or the libpq PG* variables).
#
# Exit status is non-zero when any step fails; a partial file is never left
# under the final name.

set -Eeuo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib/common.sh
. "$SCRIPT_DIR/lib/common.sh"

usage() { sed -n '2,/^$/p' "$0" | sed 's/^# \{0,1\}//'; }

objects=${BACKUP_OBJECTS:-}
while [ $# -gt 0 ]; do
  case $1 in
    --database) PGDATABASE=$2; shift 2 ;;
    --dir) BACKUP_DIR=$2; shift 2 ;;
    --env-file) BACKUP_ENV_FILE=$2; shift 2 ;;
    --keep-days) BACKUP_KEEP_DAYS=$2; shift 2 ;;
    --gpg-recipient) BACKUP_GPG_RECIPIENT=$2; shift 2 ;;
    --passphrase-file) BACKUP_PASSPHRASE_FILE=$2; shift 2 ;;
    --objects) objects=1; shift ;;
    --help | -h) usage; exit 0 ;;
    *) die "unknown option: $1 (try --help)" ;;
  esac
done

[ -n "${BACKUP_ENV_FILE:-}" ] && load_env_file "$BACKUP_ENV_FILE"

export PGDATABASE=${PGDATABASE:-rentflow}
export PGAPPNAME=rentflow-backup
backup_dir=${BACKUP_DIR:-./backups}
keep_days=${BACKUP_KEEP_DAYS:-}
recipient=${BACKUP_GPG_RECIPIENT:-}
passphrase_file=${BACKUP_PASSPHRASE_FILE:-}

case $PGDATABASE in *[!A-Za-z0-9_]* | '') die "unsupported database name: $PGDATABASE" ;; esac
case $keep_days in *[!0-9]*) die "--keep-days must be a whole number" ;; esac
[ -n "$recipient" ] && [ -n "$passphrase_file" ] && die "choose one of --gpg-recipient and --passphrase-file"
if [ -n "$recipient" ] || [ -n "$passphrase_file" ]; then need gpg; fi
[ -n "$passphrase_file" ] && { [ -r "$passphrase_file" ] || die "cannot read passphrase file"; }

check_pg_access
mkdir -p "$backup_dir"
backup_dir=$(cd "$backup_dir" && pwd)
umask 077

stamp=$(date -u +%Y%m%dT%H%M%SZ)
base="$backup_dir/rentflow-$PGDATABASE-$stamp"
dump="$base.dump"
[ -n "$recipient$passphrase_file" ] && dump="$dump.gpg"
partial="$dump.partial"

psql_pid=''
cleanup() {
  status=$?
  [ -n "$psql_pid" ] && kill "$psql_pid" 2>/dev/null || true
  rm -f "$partial" "$base.manifest.partial"
  if [ "$status" -ne 0 ]; then
    rm -f "$base.manifest" "$base.roles.sql" "$base.sha256"
    log "backup FAILED (exit $status)"
  fi
  exit "$status"
}
trap cleanup EXIT

encrypt() {
  if [ -n "$recipient" ]; then
    gpg --batch --yes --trust-model always --encrypt --recipient "$recipient" --output -
  elif [ -n "$passphrase_file" ]; then
    gpg --batch --yes --pinentry-mode loopback --passphrase-file "$passphrase_file" \
      --symmetric --cipher-algo AES256 --output -
  else
    cat
  fi
}

# --- 1. The role must see every row ------------------------------------------
sees_all=$(pg_sql -c "SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user") ||
  die "cannot connect to database '$PGDATABASE'"
[ "$sees_all" = t ] ||
  die "the connecting role is neither a superuser nor BYPASSRLS; its dump would miss tenant rows"

# --- 2. One snapshot for the dump and the manifest ---------------------------
# A session holds a repeatable-read transaction open and exports its snapshot;
# pg_dump reads from that snapshot, and the manifest is computed in the same
# transaction, so the two describe exactly the same data even on a busy system.
coproc PSQL { pg psql -X -q -At -v ON_ERROR_STOP=1 2>&1; }
psql_pid=$PSQL_PID
exec {from_psql}<&"${PSQL[0]}" {to_psql}>&"${PSQL[1]}"

printf '%s\n' \
  'BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY;' \
  'SELECT pg_export_snapshot();' >&"$to_psql"
IFS= read -r -t 60 snapshot <&"$from_psql" || die "could not open a snapshot"
snapshot=${snapshot%$'\r'}
case $snapshot in *[!0-9A-Fa-f-]* | '') die "unexpected reply while opening a snapshot: $snapshot" ;; esac

log "dumping database '$PGDATABASE'"
started=$(now_seconds)
pg pg_dump --format=custom --snapshot="$snapshot" ${BACKUP_COMPRESS:+--compress="$BACKUP_COMPRESS"} </dev/null |
  encrypt >"$partial"
dump_seconds=$(($(now_seconds) - started))

# --- 3. Manifest, from the same snapshot -------------------------------------
cat "$SCRIPT_DIR/lib/manifest.sql" >&"$to_psql"
# \q ends the session even while a copy of its input is still open elsewhere.
printf '%s\n' 'COMMIT;' '\q' >&"$to_psql"
exec {to_psql}>&-
cat <&"$from_psql" >"$base.manifest.partial"
wait "$psql_pid" || die "the manifest query failed: $(tail -n 3 "$base.manifest.partial")"
psql_pid=''
tr -d '\r' <"$base.manifest.partial" >"$base.manifest"
rm -f "$base.manifest.partial"
grep -q '^rows|' "$base.manifest" || die "the manifest is empty"

# --- 4. The file must be a readable archive ----------------------------------
[ -s "$partial" ] || die "the dump is empty"
decrypt_partial() {
  if [ -n "$recipient" ]; then
    # Only the holder of the private key can read it back; skip unless present.
    gpg --batch --quiet --decrypt "$partial" 2>/dev/null
  elif [ -n "$passphrase_file" ]; then
    gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$passphrase_file" --decrypt "$partial"
  else
    cat "$partial"
  fi
}
if [ -n "$recipient" ] && ! gpg --batch --list-secret-keys "$recipient" >/dev/null 2>&1; then
  log "the private key is not on this machine: archive listing skipped (expected on a backup host)"
else
  # pg_restore --list stops reading after the table of contents, which ends the
  # upstream command early; that is not a failure, so pipefail is off here. A
  # file that cannot be decrypted or parsed yields a count of zero and fails below.
  entries=$(set +o pipefail; decrypt_partial 2>/dev/null | pg pg_restore --list 2>/dev/null | grep -c ' TABLE DATA ' || true)
  tables=$(grep -c '^rows|' "$base.manifest")
  [ "$entries" -eq "$tables" ] ||
    die "the dump holds data for $entries tables but the database has $tables"
fi

# --- 5. Roles, for reference -------------------------------------------------
pg pg_dumpall --dbname="dbname=$PGDATABASE" --roles-only --no-role-passwords >"$base.roles.sql"

mv "$partial" "$dump"
printf '%s  %s\n' "$(sha256_of "$dump")" "$(basename "$dump")" >"$base.sha256"

size=$(file_size_bytes "$dump")
log "database backup complete: $(basename "$dump") ($size bytes, dump took ${dump_seconds}s)"

# --- 6. Object storage -------------------------------------------------------
# Files (agreements, inspection photographs, customer documents, pictures) live
# in the S3 bucket, not in the database. The database only holds their keys, so
# a restore needs both. Prefer bucket versioning plus replication at the
# provider; this copy is for stores that have neither.
if [ -n "$objects" ]; then
  need aws
  : "${S3_BUCKET:?S3_BUCKET is required for --objects}"
  : "${S3_ACCESS_KEY_ID:?S3_ACCESS_KEY_ID is required for --objects}"
  : "${S3_SECRET_ACCESS_KEY:?S3_SECRET_ACCESS_KEY is required for --objects}"
  log "copying bucket '$S3_BUCKET'"
  AWS_ACCESS_KEY_ID=$S3_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY=$S3_SECRET_ACCESS_KEY \
    AWS_DEFAULT_REGION=${S3_REGION:-us-east-1} \
    aws s3 sync "s3://$S3_BUCKET" "$backup_dir/objects/$S3_BUCKET" \
    ${S3_ENDPOINT:+--endpoint-url "$S3_ENDPOINT"} --only-show-errors
  log "bucket copy complete: $backup_dir/objects/$S3_BUCKET"
fi

# --- 7. Retention ------------------------------------------------------------
if [ -n "$keep_days" ]; then
  removed=$(find "$backup_dir" -maxdepth 1 -type f -name "rentflow-$PGDATABASE-*" -mtime +"$keep_days" -print -delete | wc -l)
  log "retention: removed $(echo "$removed" | tr -d '[:space:]') files older than $keep_days days"
fi

printf '%s\n' "$dump"
