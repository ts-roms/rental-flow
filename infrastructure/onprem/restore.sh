#!/usr/bin/env bash
# Restores a backup made by backup.sh onto a NEW, EMPTY installation.
#
#   ./restore.sh --db FILE [--files FILE] [--proxy FILE] [--passphrase-file PATH]
#
#   --db FILE      rentflow-rentflow-<time>.dump or .dump.gpg (its .manifest must
#                  be beside it; the restore is checked against it)
#   --files FILE   rentflow-files-<time>.tar.gz or .tar.gz.gpg
#   --proxy FILE   rentflow-proxy-<time>.tar.gz or .tar.gz.gpg. Only worth restoring
#                  with TLS_MODE=internal, to keep the same certificate authority
#
# It never overwrites anything. It refuses to run when RentFlow is already
# running here or when the database or the file store holds data. To restore
# over a broken installation, first remove it yourself, knowingly:
#   docker compose --env-file .env down --volumes      (this deletes its data)
#
# Before running: the installation package is unpacked, the images are loaded
# (install.sh does that), and .env exists - the old one if you kept it, or a new
# one from install.sh. With a new .env the database passwords and signing
# secrets are new, which is fine: everyone simply signs in again.
#
# Afterwards it starts RentFlow, which applies any database migrations the
# running version has beyond the backup.

set -Eeuo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

usage() { sed -n '2,/^$/p' "$0" | sed 's/^# \{0,1\}//'; }

db='' files='' proxy='' passphrase_file=${BACKUP_PASSPHRASE_FILE:-}
while [ $# -gt 0 ]; do
  case $1 in
    --db) db=$2; shift 2 ;;
    --files) files=$2; shift 2 ;;
    --proxy) proxy=$2; shift 2 ;;
    --passphrase-file) passphrase_file=$2; shift 2 ;;
    --help | -h) usage; exit 0 ;;
    *) die "unknown option: $1 (try --help)" ;;
  esac
done
[ -n "$db" ] || die "--db is required"
for file in "$db" $files $proxy; do [ -r "$file" ] || die "cannot read $file"; done
case "$db$files$proxy" in
  *.gpg*) need gpg; [ -r "$passphrase_file" ] || die "these files are encrypted: give --passphrase-file" ;;
esac

require_docker
require_env_file
for service in api worker web; do
  id=$(container_of "$service")
  if [ -n "$id" ] && [ "$(docker inspect -f '{{.State.Running}}' "$id")" = true ]; then
    die "RentFlow is running here ($service). restore.sh only fills a new, empty installation."
  fi
done

# --- Database -------------------------------------------------------------------
# A first start of the database container creates the three roles and an empty
# database owned by the right role; the dump is restored into that.
log "starting the database"
dc up -d --wait postgres
args=(--file "$db" --target rentflow)
[ -n "$passphrase_file" ] && args+=(--passphrase-file "$passphrase_file")
PG_CONTAINER=$(container_of postgres) "$ONPREM_DIR/../scripts/restore.sh" "${args[@]}"

# --- Files and proxy data -------------------------------------------------------
helper=$(docker inspect -f '{{.Config.Image}}' "$(container_of postgres)")

# unpack SERVICE PATH FILE: extracts FILE into PATH of SERVICE's (empty) volume.
unpack() {
  local service=$1 path=$2 file=$3 id
  dc up --no-start "$service" >/dev/null
  id=$(container_of "$service")
  [ -n "$id" ] || die "could not create the $service container"
  if [ "$(docker inspect -f '{{.State.Running}}' "$id")" = true ]; then
    die "$service is running; it must be stopped while its data is restored"
  fi
  # "Holds data" means holds a file: the images ship a few empty directories.
  if MSYS_NO_PATHCONV=1 docker run --rm --network none --volumes-from "$id" \
    --entrypoint sh "$helper" -c "[ -n \"\$(find '$path' -type f 2>/dev/null | head -n 1)\" ]"; then
    die "the $service volume already holds data; it will not be overwritten"
  fi
  log "restoring $(basename "$file") into $service"
  case $file in
    *.gpg)
      gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$passphrase_file" \
        --decrypt "$file"
      ;;
    *) cat "$file" ;;
  esac | MSYS_NO_PATHCONV=1 docker run --rm -i --network none --volumes-from "$id" \
    --entrypoint tar "$helper" -C "$path" -xzf -
}
[ -z "$files" ] || unpack storage /data "$files"
[ -z "$proxy" ] || unpack caddy /data "$proxy"

# --- Start ----------------------------------------------------------------------
log "starting RentFlow $(env_value RENTFLOW_VERSION)"
dc up -d --wait
wait_ready >/dev/null || die "the API is running but not ready; see: docker compose logs api"
log "restore complete. RentFlow is running at $(env_value APP_URL)"
[ -n "$files" ] || log "no --files was given: documents and photographs are missing until restored"
