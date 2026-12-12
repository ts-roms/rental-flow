#!/usr/bin/env bash
# Backs up an on-premises RentFlow: the database, the stored files and the
# proxy's certificates.
#
#   ./backup.sh [--dir PATH] [--keep-days N] [--passphrase-file PATH]
#
# Writes, into the backup directory (default: ./backups):
#   rentflow-rentflow-<time>.dump[.gpg]     the database (with .manifest, .sha256
#                                           and .roles.sql beside it)
#   rentflow-files-<time>.tar.gz[.gpg]      every stored file
#   rentflow-proxy-<time>.tar.gz[.gpg]      certificates, and with TLS_MODE=internal
#                                           the installation's certificate authority
#
# RentFlow keeps running. The database dump is one consistent snapshot. The
# file archive is taken a moment later, so it may hold a file uploaded in
# between; restore.sh copes with that (an extra file is harmless).
#
#   --keep-days N           afterwards, delete this script's backups older than N days
#   --passphrase-file PATH  encrypt the database dump and the file and proxy archives with
#                           this passphrase (AES-256; needs gpg). The .manifest (row counts
#                           and schema facts, no row data) and .roles.sql (no passwords)
#                           beside the dump stay readable. upgrade.sh runs this script, so
#                           set BACKUP_PASSPHRASE_FILE to have its backup encrypted too.
#
# NOT in the backup: the .env file. It holds the secrets; keep a copy of it
# somewhere safe yourself. And a backup on this server does not survive this
# server: copy the directory elsewhere.
#
# The licence is stored in the database and is part of the dump.

set -Eeuo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

usage() { sed -n '2,/^$/p' "$0" | sed 's/^# \{0,1\}//'; }

dir=${BACKUP_DIR:-$ONPREM_DIR/backups}
keep_days=${BACKUP_KEEP_DAYS:-}
passphrase_file=${BACKUP_PASSPHRASE_FILE:-}
while [ $# -gt 0 ]; do
  case $1 in
    --dir) dir=$2; shift 2 ;;
    --keep-days) keep_days=$2; shift 2 ;;
    --passphrase-file) passphrase_file=$2; shift 2 ;;
    --help | -h) usage; exit 0 ;;
    *) die "unknown option: $1 (try --help)" ;;
  esac
done
case $keep_days in *[!0-9]*) die "--keep-days must be a whole number" ;; esac
if [ -n "$passphrase_file" ]; then
  need gpg
  [ -r "$passphrase_file" ] || die "cannot read passphrase file"
fi

require_docker
require_env_file
postgres=$(container_of postgres)
[ -n "$postgres" ] || die "the database container does not exist - is RentFlow installed here?"

mkdir -p "$dir"
chmod 700 "$dir" 2>/dev/null || true

# --- Database -------------------------------------------------------------------
# The container's own superuser, over its local socket: sees every row and
# needs no password.
args=(--dir "$dir" --database rentflow)
[ -n "$passphrase_file" ] && args+=(--passphrase-file "$passphrase_file")
PG_CONTAINER=$postgres BACKUP_KEEP_DAYS='' BACKUP_OBJECTS='' \
  "$ONPREM_DIR/../scripts/backup.sh" "${args[@]}"

# --- Files and proxy data -------------------------------------------------------
stamp=$(date -u +%Y%m%dT%H%M%SZ)
helper=$(docker inspect -f '{{.Config.Image}}' "$postgres")

# archive SERVICE PATH NAME: tars PATH of SERVICE's volumes to <dir>/NAME.tar.gz.
# A helper container reads the volumes; the PostgreSQL image is used for it
# because it is certain to be on the server already.
archive() {
  local service=$1 path=$2 name=$3 id out partial
  id=$(container_of "$service")
  [ -n "$id" ] || die "the $service container does not exist"
  out="$dir/$name-$stamp.tar.gz"
  [ -n "$passphrase_file" ] && out="$out.gpg"
  partial="$out.partial"
  if [ -n "$passphrase_file" ]; then
    MSYS_NO_PATHCONV=1 docker run --rm --network none --volumes-from "$id:ro" \
      --entrypoint tar "$helper" -C "$path" -czf - . |
      gpg --batch --yes --pinentry-mode loopback --passphrase-file "$passphrase_file" \
        --symmetric --cipher-algo AES256 --output "$partial"
  else
    MSYS_NO_PATHCONV=1 docker run --rm --network none --volumes-from "$id:ro" \
      --entrypoint tar "$helper" -C "$path" -czf - . >"$partial"
  fi
  [ -s "$partial" ] || die "the $name archive is empty"
  mv "$partial" "$out"
  chmod 600 "$out"
  printf '%s  %s\n' "$(sha256_of "$out")" "$(basename "$out")" >"$out.sha256"
  log "$name: $(basename "$out") ($(file_size_bytes "$out") bytes)"
}
archive storage /data rentflow-files
archive caddy /data rentflow-proxy

if [ -n "$keep_days" ]; then
  find "$dir" -maxdepth 1 -type f -name 'rentflow-*' -mtime +"$keep_days" -print -delete |
    while IFS= read -r old; do log "removed old backup file $(basename "$old")"; done
fi
log "backup complete in $dir"
