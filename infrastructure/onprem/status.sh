#!/usr/bin/env bash
# Health of an on-premises RentFlow.
#
#   ./status.sh                           containers, and the API's readiness check
#   ./status.sh --root-certificate FILE   also write the certificate authority's
#                                         root certificate to FILE (TLS_MODE=internal),
#                                         for the computers that use RentFlow to trust
#
# Exit status is 0 only when every service is up and the API reports that its
# database and its job queue are reachable. Suitable for a monitoring check.

set -Eeuo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

usage() { sed -n '2,/^$/p' "$0" | sed 's/^# \{0,1\}//'; }

root_certificate=''
while [ $# -gt 0 ]; do
  case $1 in
    --root-certificate) root_certificate=$2; shift 2 ;;
    --help | -h) usage; exit 0 ;;
    *) die "unknown option: $1 (try --help)" ;;
  esac
done

require_docker
require_env_file

say "RentFlow $(env_value RENTFLOW_VERSION) at $(env_value APP_URL)"
say ""
dc ps --format 'table {{.Service}}\t{{.State}}\t{{.Status}}'
say ""

failed=''
for service in caddy web api worker postgres redis storage; do
  id=$(container_of "$service")
  state=$([ -n "$id" ] && docker inspect -f '{{.State.Status}}{{if .State.Health}}/{{.State.Health.Status}}{{end}}' "$id" || echo missing)
  case $state in
    running | running/healthy) ;;
    *) failed="$failed $service($state)" ;;
  esac
done

say "API readiness (database, cache, queue):"
if ! wait_ready; then failed="$failed api-readiness"; fi

if [ -n "$root_certificate" ]; then
  MSYS_NO_PATHCONV=1 dc exec -T caddy cat /data/caddy/pki/authorities/local/root.crt >"$root_certificate" ||
    die "no root certificate: it exists only with TLS_MODE=internal, after the first start"
  say ""
  say "Root certificate written to $root_certificate"
fi

say ""
if [ -n "$failed" ]; then
  say "NOT HEALTHY:$failed"
  exit 1
fi
say "Healthy. The licence is shown on the administrator's Licence page."
