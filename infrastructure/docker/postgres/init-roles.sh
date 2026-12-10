#!/bin/sh
# Creates the RentFlow database and its three roles on first container start.
#
#   rentflow_migrator  owns the schema; used only to run migrations
#   rentflow_app       runtime role; row-level security is enforced
#   rentflow_platform  platform administration and cross-tenant jobs (BYPASSRLS)
#
# For managed databases, run the equivalent statements once by hand.
set -eu

psql -v ON_ERROR_STOP=1 \
  -v migrator_password="$DB_MIGRATOR_PASSWORD" \
  -v app_password="$DB_APP_PASSWORD" \
  -v platform_password="$DB_PLATFORM_PASSWORD" \
  --username "$POSTGRES_USER" --dbname postgres <<'EOSQL'
CREATE ROLE rentflow_migrator LOGIN CREATEDB PASSWORD :'migrator_password';
CREATE ROLE rentflow_app LOGIN PASSWORD :'app_password';
CREATE ROLE rentflow_platform LOGIN BYPASSRLS PASSWORD :'platform_password';
CREATE DATABASE rentflow OWNER rentflow_migrator;
REVOKE ALL ON DATABASE rentflow FROM PUBLIC;
GRANT CONNECT ON DATABASE rentflow TO rentflow_app, rentflow_platform;
EOSQL
