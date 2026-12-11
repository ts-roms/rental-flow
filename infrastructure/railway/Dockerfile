# syntax=docker/dockerfile:1
# RentFlow images for Railway. One file builds three services; the service's
# RENTFLOW_SERVICE variable (api, worker or web) picks which one, because
# Railway always builds the last stage of a Dockerfile and has no build target.
#
# This repeats infrastructure/docker/Dockerfile with what Railway needs changed:
#   - no build cache mounts: Railway only accepts them with the service's id in
#     the mount id, which a file shared by three services cannot carry;
#   - the api image also holds the migration bundle, so migrations and the
#     reference-data seed run as the api's pre-deploy command;
#   - the web image is built for any address (NEXT_PUBLIC_API_URL=same-origin):
#     the edge service puts the API under the same host as the pages.
# Keep the build and trim steps in step with the other file.
#
# Try it locally from the repository root:
#   docker build -f infrastructure/railway/Dockerfile --build-arg RENTFLOW_SERVICE=api -t rentflow-railway-api .

ARG NODE_IMAGE=node:24-alpine
# Set as a service variable on Railway, which passes variables as build arguments.
ARG RENTFLOW_SERVICE

# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true \
    NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@12.11.2
WORKDIR /repo

# ---------------------------------------------------------------------------
FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN pnpm fetch
COPY . .
RUN pnpm install --frozen-lockfile --offline

ENV NEXT_PUBLIC_API_URL=same-origin \
    NEXT_OUTPUT=standalone
RUN pnpm build

RUN pnpm --filter @rentflow/api deploy --prod --legacy /out/api \
 && pnpm --filter @rentflow/worker deploy --prod --legacy /out/worker \
 && pnpm --filter @rentflow/database deploy --legacy /out/migrate

RUN set -eu; \
    for app in api worker; do \
      node infrastructure/docker/prune-optional-peers.mjs /out/$app prisma typescript | tail -n 1; \
      find /out/$app/node_modules/.pnpm -path '*/@prisma/client/runtime/query_compiler_*' \
        ! -name '*postgresql*' -delete; \
      rm -rf /out/$app/src /out/$app/test /out/$app/.turbo /out/$app/tsconfig*.json /out/$app/vitest*.ts; \
      (cd /out/$app && node -e "require('node:module').createRequire(require.resolve('bullmq'))('ioredis')"); \
    done; \
    rm -rf /out/migrate/src /out/migrate/.turbo /out/migrate/tsconfig*.json; \
    cp infrastructure/railway/bootstrap-roles.mjs infrastructure/railway/predeploy.sh /out/migrate/; \
    cd /out/api && node --input-type=module -e "await import('./dist/app.module.js')"

# ---------------------------------------------------------------------------
# The API, with the migration bundle beside it for the pre-deploy command:
#   sh /migrate/predeploy.sh
FROM ${NODE_IMAGE} AS api
ENV NODE_ENV=production \
    CHECKPOINT_DISABLE=1
WORKDIR /app
COPY --from=build --chown=node:node /out/api ./
COPY --from=build --chown=node:node /out/migrate /migrate
USER node
EXPOSE 4100
CMD ["node", "dist/main.js"]

# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS worker
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out/worker ./
USER node
CMD ["node", "dist/main.js"]

# ---------------------------------------------------------------------------
# Listens on every address, IPv6 included: Railway's private network needs it.
FROM ${NODE_IMAGE} AS web
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=::
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

# ---------------------------------------------------------------------------
# The image Railway deploys: the stage named by RENTFLOW_SERVICE.
FROM ${RENTFLOW_SERVICE} AS selected
