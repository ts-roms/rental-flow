# Shared by the on-premises scripts. Sourced, not run.
#
#   RENTFLOW_ENV_FILE   the installation's env file (default: .env beside the scripts)
#   RENTFLOW_PROJECT    Docker Compose project name (default: rentflow-onprem,
#                       from docker-compose.yml). Set it to run a second
#                       installation on one server.

ONPREM_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ENV_FILE=${RENTFLOW_ENV_FILE:-$ONPREM_DIR/.env}

# shellcheck source=../scripts/lib/common.sh
. "$ONPREM_DIR/../scripts/lib/common.sh"

say() { printf '%s\n' "$*"; }

require_docker() {
  need docker
  docker compose version >/dev/null 2>&1 ||
    die "Docker Compose v2 is required ('docker compose version' failed)"
  docker info >/dev/null 2>&1 || die "cannot talk to Docker: is it running, and may this user use it?"
}

require_env_file() {
  [ -r "$ENV_FILE" ] || die "no env file at $ENV_FILE - run install.sh first"
}

# docker compose for this installation.
dc() {
  docker compose ${RENTFLOW_PROJECT:+-p "$RENTFLOW_PROJECT"} \
    --env-file "$ENV_FILE" -f "$ONPREM_DIR/docker-compose.yml" "$@"
}

# The value of KEY in the env file, without loading the file into this shell.
env_value() {
  local key=$1 line
  line=$(grep -E "^${key}=" "$ENV_FILE" | tail -n 1) || true
  line=${line%$'\r'}
  printf '%s' "${line#*=}"
}

# Replaces (or adds) KEY=value in the env file.
set_env_value() {
  local key=$1 value=$2 tmp line found=''
  tmp=$(mktemp "$ENV_FILE.XXXXXX")
  chmod 600 "$tmp"
  while IFS= read -r line || [ -n "$line" ]; do
    case $line in
      "$key="*) printf '%s=%s\n' "$key" "$value"; found=1 ;;
      *) printf '%s\n' "$line" ;;
    esac
  done <"$ENV_FILE" >"$tmp"
  [ -n "$found" ] || printf '%s=%s\n' "$key" "$value" >>"$tmp"
  mv "$tmp" "$ENV_FILE"
}

# N random bytes as hexadecimal: letters and digits only, safe inside a URL.
random_hex() {
  od -An -tx1 -N"$1" /dev/urandom | tr -d ' \n'
}

# The id of a service's container, running or not. Empty when there is none.
container_of() {
  dc ps -aq "$1" 2>/dev/null | head -n 1
}

# A path Docker can mount. Git Bash on Windows needs the Windows form.
mountable() {
  (cd "$1" && { pwd -W 2>/dev/null || pwd; })
}

# Loads image archives (docker save) into Docker.
load_images() {
  local file
  for file in "$@"; do
    [ -r "$file" ] || die "cannot read image file: $file"
    log "loading images from $file"
    docker load -i "$file" >/dev/null
  done
}

# Runs a command inside the running api container. Variables named with -e are
# passed from this shell's environment, so no secret appears on a command line.
api_exec() {
  dc exec -T "$@"
}

wait_ready() {
  api_exec api node -e "
    fetch('http://127.0.0.1:4100/health/ready')
      .then(async (r) => { process.stdout.write((await r.text()) + '\n'); process.exit(r.ok ? 0 : 1); })
      .catch((e) => { process.stderr.write(String(e) + '\n'); process.exit(1); });"
}
