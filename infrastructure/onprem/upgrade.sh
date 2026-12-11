#!/usr/bin/env bash
# Upgrades an on-premises RentFlow to another version.
#
#   ./upgrade.sh --version VERSION [--images FILE]... [--skip-backup]
#
#   1. Takes a backup (backup.sh), unless --skip-backup.
#   2. Loads the new images: the files given with --images, or images/*.tar
#      from the new installation package.
#   3. Writes the version to .env and restarts. The database migrations of the
#      new version run before the application starts; if they fail, the
#      application does not start on a half-changed database.
#   4. Waits until everything is healthy.
#
# Expect a minute or two during which RentFlow does not answer.
#
# Going back. Migrations only go forward, so returning to the previous version
# means restoring the backup taken in step 1 (restore.sh) and setting the old
# version again. The script prints the exact names when it finishes.

set -Eeuo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

usage() { sed -n '2,/^$/p' "$0" | sed 's/^# \{0,1\}//'; }

version=''
backup=1
images=()
while [ $# -gt 0 ]; do
  case $1 in
    --version) version=$2; shift 2 ;;
    --images) images+=("$2"); shift 2 ;;
    --skip-backup) backup=''; shift ;;
    --help | -h) usage; exit 0 ;;
    *) die "unknown option: $1 (try --help)" ;;
  esac
done
[ -n "$version" ] || die "--version is required"
case $version in *[!A-Za-z0-9._-]*) die "that does not look like a version: $version" ;; esac

require_docker
require_env_file
previous=$(env_value RENTFLOW_VERSION)
[ -n "$(container_of postgres)" ] || die "nothing is installed here yet - use install.sh"

if [ -n "$backup" ]; then
  log "backing up before the upgrade"
  "$ONPREM_DIR/backup.sh"
fi

if [ ${#images[@]} -eq 0 ]; then
  for file in "$ONPREM_DIR"/../../images/*.tar; do
    [ -e "$file" ] && images+=("$file")
  done
fi
[ ${#images[@]} -eq 0 ] || load_images "${images[@]}"

prefix=$(env_value IMAGE_PREFIX)
for image in api worker migrate web; do
  docker image inspect "${prefix:-rentflow}/$image:$version" >/dev/null 2>&1 ||
    log "image ${prefix:-rentflow}/$image:$version is not loaded; Docker will try to pull it"
done

set_env_value RENTFLOW_VERSION "$version"
log "upgrading from $previous to $version"
if ! dc up -d --wait; then
  log "ERROR: version $version did not start. The settings still say $version."
  log "Look at: docker compose logs migrate api"
  log "To go back: restore the backup just taken, then run"
  log "  ./upgrade.sh --version $previous --skip-backup"
  exit 1
fi
wait_ready >/dev/null || die "the API is running but not ready; see: docker compose logs api"
log "RentFlow $version is running (was $previous)"
