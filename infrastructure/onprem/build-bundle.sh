#!/usr/bin/env bash
# For the supplier: builds the installation package that goes to a customer.
#
#   infrastructure/onprem/build-bundle.sh --version VERSION [--out DIR] [--with-third-party]
#
# Produces <out>/rentflow-onprem-<version>.tar.gz (default out: ./dist-onprem)
# holding:
#   infrastructure/onprem/        compose file, proxy configuration, scripts, env template
#   infrastructure/scripts/       the backup and restore scripts the above use
#   infrastructure/deployment/storage-init.mjs, infrastructure/docker/postgres/init-roles.sh
#   images/rentflow-<version>.tar the four RentFlow images
#   ON-PREMISES.md                the installation guide
#
#   --with-third-party   also put the proxy, PostgreSQL, Redis and object-store
#                        images in the package, for a server with no internet access
#
# One package serves every customer: nothing about a customer is in it. What
# makes an installation a particular customer's is its licence file, which is
# issued separately (packages/licensing) and never by this script.
#
# It refuses to build when packages/licensing/src/keys.ts lists no production
# public key, because such a build could never accept a licence.

set -Eeuo pipefail
ONPREM_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(cd "$ONPREM_DIR/../.." && pwd)
# shellcheck source=../scripts/lib/common.sh
. "$ROOT/infrastructure/scripts/lib/common.sh"

usage() { sed -n '2,/^$/p' "$0" | sed 's/^# \{0,1\}//'; }

version='' out="$ROOT/dist-onprem" third_party=''
while [ $# -gt 0 ]; do
  case $1 in
    --version) version=$2; shift 2 ;;
    --out) out=$2; shift 2 ;;
    --with-third-party) third_party=1; shift ;;
    --help | -h) usage; exit 0 ;;
    *) die "unknown option: $1 (try --help)" ;;
  esac
done
[ -n "$version" ] || die "--version is required"
case $version in *[!A-Za-z0-9._-]*) die "that does not look like a version: $version" ;; esac
need docker
need tar

# A production key is an entry between the braces of PRODUCTION_PUBLIC_KEYS.
if ! awk '/PRODUCTION_PUBLIC_KEYS/ && /=/ {inside=1} inside && /^\s*'"'"'[^'"'"']+'"'"':/ {found=1} inside && /};/ {inside=0} END {exit !found}' \
  "$ROOT/packages/licensing/src/keys.ts"; then
  die "packages/licensing/src/keys.ts lists no production public key; this build could accept no licence. Run 'licence keygen' and add the key first."
fi

prefix=${IMAGE_PREFIX:-rentflow}
images=()
for target in api worker migrate web; do
  log "building $prefix/$target:$version"
  docker build -q -f "$ROOT/infrastructure/docker/Dockerfile" --target "$target" \
    --build-arg NEXT_PUBLIC_API_URL=same-origin -t "$prefix/$target:$version" "$ROOT" >/dev/null
  images+=("$prefix/$target:$version")
done

if [ -n "$third_party" ]; then
  # The image names the compose file runs, defaults included.
  while IFS= read -r image; do
    case $image in "$prefix"/*) continue ;; esac
    log "pulling $image"
    docker pull -q "$image" >/dev/null
    images+=("$image")
  done < <(
    cd "$ONPREM_DIR" && RENTFLOW_VERSION=$version APP_DOMAIN=x APP_URL=https://x \
      JWT_ACCESS_SECRET=x CSRF_SECRET=x POSTGRES_SUPERUSER_PASSWORD=x DB_MIGRATOR_PASSWORD=x \
      DB_APP_PASSWORD=x DB_PLATFORM_PASSWORD=x S3_ACCESS_KEY_ID=x S3_SECRET_ACCESS_KEY=x \
      SMTP_HOST=x SMTP_PORT=25 MAIL_FROM=x docker compose -f docker-compose.yml config --images | sort -u
  )
fi

name="rentflow-onprem-$version"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
tree="$stage/$name"
mkdir -p "$tree/images" "$tree/infrastructure/onprem/certs" "$tree/infrastructure/deployment" \
  "$tree/infrastructure/docker/postgres" "$tree/infrastructure/scripts"

cp "$ONPREM_DIR"/docker-compose.yml "$ONPREM_DIR"/.env.example "$ONPREM_DIR"/lib.sh \
  "$ONPREM_DIR"/install.sh "$ONPREM_DIR"/upgrade.sh "$ONPREM_DIR"/backup.sh \
  "$ONPREM_DIR"/restore.sh "$ONPREM_DIR"/status.sh "$tree/infrastructure/onprem/"
cp -R "$ONPREM_DIR/caddy" "$tree/infrastructure/onprem/caddy"
cp "$ONPREM_DIR/certs/README.md" "$tree/infrastructure/onprem/certs/"
cp "$ROOT/infrastructure/deployment/storage-init.mjs" "$tree/infrastructure/deployment/"
cp "$ROOT/infrastructure/docker/postgres/init-roles.sh" "$tree/infrastructure/docker/postgres/"
cp "$ROOT/infrastructure/scripts/backup.sh" "$ROOT/infrastructure/scripts/restore.sh" \
  "$tree/infrastructure/scripts/"
cp -R "$ROOT/infrastructure/scripts/lib" "$tree/infrastructure/scripts/lib"
cp "$ROOT/docs/deployment/on-premises.md" "$tree/ON-PREMISES.md"
chmod +x "$tree"/infrastructure/onprem/*.sh "$tree"/infrastructure/scripts/*.sh \
  "$tree/infrastructure/docker/postgres/init-roles.sh"
# The version the customer's .env starts from.
sed -i.bak "s/^RENTFLOW_VERSION=.*/RENTFLOW_VERSION=$version/" "$tree/infrastructure/onprem/.env.example"
rm -f "$tree/infrastructure/onprem/.env.example.bak"

log "saving ${#images[@]} images"
docker save -o "$tree/images/rentflow-$version.tar" "${images[@]}"

mkdir -p "$out"
tar -C "$stage" -czf "$out/$name.tar.gz" "$name"
printf '%s  %s\n' "$(sha256_of "$out/$name.tar.gz")" "$name.tar.gz" >"$out/$name.tar.gz.sha256"
log "package: $out/$name.tar.gz ($(file_size_bytes "$out/$name.tar.gz") bytes)"
