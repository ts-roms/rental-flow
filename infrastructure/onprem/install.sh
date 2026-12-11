#!/usr/bin/env bash
# First run of an on-premises RentFlow.
#
#   ./install.sh [--licence FILE] [--images FILE]...
#
# What it does, in order. Every step is safe to repeat, so after fixing a
# problem simply run it again.
#
#   1. Creates .env from .env.example with freshly generated secrets, then
#      stops so you can set the address and the mail server.
#   2. Loads the RentFlow images that came with the package (images/*.tar),
#      or the files given with --images.
#   3. Starts everything and waits until it is healthy. Starting applies the
#      database migrations and writes the reference data (permissions, roles,
#      plans) before the application comes up.
#   4. Creates the business and its owner.
#   5. Creates the administrator of the installation.
#   6. Installs the licence given with --licence.
#
# Steps 4 and 5 ask for names, addresses and passwords. To run without
# questions, put the answers in the environment:
#   BUSINESS_NAME  OWNER_EMAIL  OWNER_PASSWORD  [OWNER_FIRST_NAME OWNER_LAST_NAME]
#   PLATFORM_ADMIN_EMAIL  PLATFORM_ADMIN_PASSWORD
# Passwords are never written to disk or shown.
#
# Without a licence the business can be viewed but not changed. Install one
# later on the Licence page, or with: ./install.sh --licence FILE

set -Eeuo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

usage() { sed -n '2,/^$/p' "$0" | sed 's/^# \{0,1\}//'; }

licence=''
images=()
while [ $# -gt 0 ]; do
  case $1 in
    --licence | --license) licence=$2; shift 2 ;;
    --images) images+=("$2"); shift 2 ;;
    --help | -h) usage; exit 0 ;;
    *) die "unknown option: $1 (try --help)" ;;
  esac
done
[ -z "$licence" ] || [ -r "$licence" ] || die "cannot read licence file: $licence"

require_docker

# --- 1. Settings ----------------------------------------------------------------
if [ ! -e "$ENV_FILE" ]; then
  cp "$ONPREM_DIR/.env.example" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  for key in JWT_ACCESS_SECRET CSRF_SECRET; do set_env_value "$key" "$(random_hex 32)"; done
  for key in POSTGRES_SUPERUSER_PASSWORD DB_MIGRATOR_PASSWORD DB_APP_PASSWORD \
    DB_PLATFORM_PASSWORD S3_SECRET_ACCESS_KEY; do
    set_env_value "$key" "$(random_hex 24)"
  done
  set_env_value S3_ACCESS_KEY_ID "$(random_hex 10)"
  say "Created $ENV_FILE with new secrets."
  say "Open it, set every line marked CHANGE_ME (version, address, mail server),"
  say "then run this script again."
  exit 0
fi
require_env_file
if grep -Eq '^[A-Z0-9_]+=.*(CHANGE_ME|GENERATE_ME)' "$ENV_FILE"; then
  grep -En '^[A-Z0-9_]+=.*(CHANGE_ME|GENERATE_ME)' "$ENV_FILE" | sed 's/=.*//' >&2
  die "the settings above in $ENV_FILE still hold a placeholder"
fi
case $(env_value TLS_MODE) in
  '' | internal | acme) ;;
  files)
    for pem in fullchain.pem privkey.pem; do
      [ -r "$ONPREM_DIR/certs/$pem" ] || die "TLS_MODE=files needs certs/$pem"
    done
    ;;
  *) die "TLS_MODE must be internal, files or acme" ;;
esac
if [ "$(env_value TLS_MODE)" = acme ] && [ -z "$(env_value ACME_EMAIL)" ]; then
  die "TLS_MODE=acme needs ACME_EMAIL"
fi

# --- 2. Images ------------------------------------------------------------------
if [ ${#images[@]} -eq 0 ]; then
  for file in "$ONPREM_DIR"/../../images/*.tar; do
    [ -e "$file" ] && images+=("$file")
  done
fi
[ ${#images[@]} -eq 0 ] || load_images "${images[@]}"

# --- 3. Start -------------------------------------------------------------------
log "starting RentFlow $(env_value RENTFLOW_VERSION) (the first start takes a few minutes)"
dc up -d --wait
wait_ready >/dev/null || die "the API is running but not ready; see: docker compose logs api"

# --- 4 and 5. The business and the administrator ----------------------------------
ask() { # ask VARIABLE "Question"
  local name=$1 answer
  [ -n "${!name:-}" ] && return 0
  [ -t 0 ] || die "$name is not set and there is no terminal to ask on"
  read -r -p "$2: " answer
  [ -n "$answer" ] || die "$name is required"
  export "$name=$answer"
}
ask_password() { # ask_password VARIABLE "Question"
  local name=$1 first second
  [ -n "${!name:-}" ] && { export "$name"; return 0; }
  [ -t 0 ] || die "$name is not set and there is no terminal to ask on"
  read -r -s -p "$2: " first; printf '\n' >&2
  read -r -s -p "Again: " second; printf '\n' >&2
  [ "$first" = "$second" ] || die "the two passwords differ"
  export "$name=$first"
}

# Asked of the API so the answer never depends on what this script remembers.
has_business=$(api_exec api node -e "
  const { createPrismaClient } = require('@rentflow/database');
  const db = createPrismaClient(process.env.DATABASE_PLATFORM_URL);
  db.tenant.count({ where: { status: { not: 'ARCHIVED' } } })
    .then((n) => { process.stdout.write(n > 0 ? 'yes' : 'no'); return db.\$disconnect(); })
    .catch((e) => { process.stderr.write(String(e) + '\n'); process.exit(1); });")

if [ "$has_business" = yes ]; then
  log "a business already exists; leaving it as it is"
else
  say ""
  say "The business this installation is for, and the person who owns its account."
  say "Passwords need at least 10 characters, with a letter and a number."
  ask BUSINESS_NAME "Business name"
  ask OWNER_EMAIL "Owner's email address"
  ask_password OWNER_PASSWORD "Owner's password"
  export OWNER_FIRST_NAME=${OWNER_FIRST_NAME:-} OWNER_LAST_NAME=${OWNER_LAST_NAME:-}
  api_exec -e BUSINESS_NAME -e OWNER_EMAIL -e OWNER_PASSWORD -e OWNER_FIRST_NAME -e OWNER_LAST_NAME \
    api node dist/cli/create-business.js

  say ""
  say "The administrator of the installation: installs the licence and reads the"
  say "audit log. Give the owner's address to make the owner the administrator."
  ask PLATFORM_ADMIN_EMAIL "Administrator's email address"
  if [ "$PLATFORM_ADMIN_EMAIL" != "$OWNER_EMAIL" ]; then
    ask_password PLATFORM_ADMIN_PASSWORD "Administrator's password"
  fi
  export PLATFORM_ADMIN_PASSWORD=${PLATFORM_ADMIN_PASSWORD:-}
  api_exec -e PLATFORM_ADMIN_EMAIL -e PLATFORM_ADMIN_PASSWORD \
    api node dist/cli/create-platform-admin.js
fi

# --- 6. Licence -----------------------------------------------------------------
if [ -n "$licence" ]; then
  api_exec api node dist/cli/install-licence.js - <"$licence"
else
  say ""
  say "No licence was given. Until one is installed the business can be viewed"
  say "but not changed. Sign in as the administrator and open Licence, or run:"
  say "  ./install.sh --licence FILE"
fi

say ""
say "RentFlow is running at $(env_value APP_URL)"
if [ "$(env_value TLS_MODE)" = internal ] || [ -z "$(env_value TLS_MODE)" ]; then
  say "Browsers will warn about the certificate until your computers trust it:"
  say "  ./status.sh --root-certificate rentflow-root.crt"
fi
