# Shared by backup.sh and restore.sh. Sourced, not run.
#
# Two ways to reach PostgreSQL:
#
#   direct  pg_dump, pg_restore and psql from this machine's PATH. Connection
#           details come from the standard libpq variables (PGHOST, PGPORT,
#           PGUSER, PGPASSWORD or PGPASSFILE, PGSSLMODE). The client tools must
#           be the server's major version or newer.
#
#   docker  set PG_CONTAINER to a running PostgreSQL container. The tools inside
#           the container are used, over its local socket, as PG_CONTAINER_USER
#           (default: postgres). No password is needed and the versions always
#           match. This is also what makes the scripts usable from Git Bash on
#           Windows.
#
# Passwords are never placed on a command line.

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
die() { log "ERROR: $*"; exit 1; }

need() { command -v "$1" >/dev/null 2>&1 || die "'$1' is required but was not found on PATH"; }

# Loads KEY=value lines from a file into the environment without printing them.
# Only simple assignments are read; the file is not executed as a script.
load_env_file() {
  local file=$1 line key value
  [ -r "$file" ] || die "cannot read env file: $file"
  while IFS= read -r line || [ -n "$line" ]; do
    line=${line%$'\r'}
    case $line in '' | '#'*) continue ;; esac
    key=${line%%=*}
    value=${line#*=}
    case $key in *[!A-Za-z0-9_]* | '') continue ;; esac
    # Strip one pair of surrounding quotes.
    case $value in
      \"*\") value=${value#\"} value=${value%\"} ;;
      \'*\') value=${value#\'} value=${value%\'} ;;
    esac
    # Values already in the environment win, as they do for the applications.
    if [ -z "${!key+x}" ]; then export "$key=$value"; fi
  done <"$file"
}

# Runs a PostgreSQL client tool either in the container or directly.
#   pg <tool> [args...]
pg() {
  local tool=$1
  shift
  if [ -n "${PG_CONTAINER:-}" ]; then
    # MSYS_NO_PATHCONV stops Git Bash rewriting arguments that look like paths.
    MSYS_NO_PATHCONV=1 docker exec -i \
      -e PGDATABASE -e PGOPTIONS -e PGAPPNAME \
      "$PG_CONTAINER" "$tool" -U "${PG_CONTAINER_USER:-postgres}" "$@"
  else
    "$tool" --no-password "$@"
  fi
}

# psql for scripts: no psqlrc, quiet, unaligned, tuples only, stop on error.
pg_sql() { pg psql -X -q -At -v ON_ERROR_STOP=1 "$@"; }

check_pg_access() {
  if [ -n "${PG_CONTAINER:-}" ]; then
    need docker
    docker inspect -f '{{.State.Running}}' "$PG_CONTAINER" 2>/dev/null | grep -q true ||
      die "container '$PG_CONTAINER' is not running"
  else
    need psql
    need pg_dump
    need pg_restore
  fi
}

now_seconds() { date +%s; }

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

file_size_bytes() { wc -c <"$1" | tr -d '[:space:]'; }

# The comparable part of a manifest: everything but the "info|" lines.
manifest_facts() { grep -v '^info|' "$1" | LC_ALL=C sort; }
