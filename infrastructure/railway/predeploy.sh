#!/bin/sh
# Runs before each deploy of the api service on Railway, inside the api image:
#   1. creates RentFlow's database and its three roles if they are missing;
#   2. applies pending migrations as the schema owner;
#   3. brings the reference data (permissions, built-in roles, initial plans) up to date.
# Every step is safe to repeat. A failure stops the deploy; the running version stays up.
set -eu
cd /migrate
node bootstrap-roles.mjs
node_modules/.bin/prisma migrate deploy
node dist/seed.js
