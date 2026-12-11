# syntax=docker/dockerfile:1
# RentFlow container images. Build from the repository root:
#
#   docker build -f infrastructure/docker/Dockerfile --target api     -t rentflow-api .
#   docker build -f infrastructure/docker/Dockerfile --target worker  -t rentflow-worker .
#   docker build -f infrastructure/docker/Dockerfile --target migrate -t rentflow-migrate .
#   docker build -f infrastructure/docker/Dockerfile --target web     -t rentflow-web \
#     --build-arg NEXT_PUBLIC_API_URL=https://api.example.com .
#
# No secrets are baked into any image. Configuration is supplied at run time.

ARG NODE_IMAGE=node:24-alpine

# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true \
    NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@12.11.2
WORKDIR /repo

# ---------------------------------------------------------------------------
# Installs every dependency and builds every workspace project once.
FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --frozen-lockfile --offline

# NEXT_PUBLIC_* values are inlined into the browser bundle at build time.
ARG NEXT_PUBLIC_API_URL=http://localhost:4100
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} \
    NEXT_OUTPUT=standalone
RUN pnpm build

# Self-contained production bundles: compiled output plus production dependencies only.
# The migrate bundle is the database package with its development dependencies,
# because the Prisma command-line tool is one of them.
RUN pnpm --filter @rentflow/api deploy --prod --legacy /out/api \
 && pnpm --filter @rentflow/worker deploy --prod --legacy /out/worker \
 && pnpm --filter @rentflow/database deploy --legacy /out/migrate

# Trim the two runtime bundles:
#   - the Prisma command-line tool and TypeScript, which arrive as optional peers
#     of @prisma/client, with everything only they bring in (the studio, a local
#     database engine, ...) - see prune-optional-peers.mjs;
#   - query compilers for databases other than PostgreSQL;
#   - sources, tests and build configuration, which `pnpm deploy` copies along.
# Then check what is left: BullMQ must still find ioredis (it loads it lazily, as
# an optional peer), and the API's whole module graph must load.
RUN set -eu; \
    for app in api worker; do \
      node infrastructure/docker/prune-optional-peers.mjs /out/$app prisma typescript | tail -n 1; \
      find /out/$app/node_modules/.pnpm -path '*/@prisma/client/runtime/query_compiler_*' \
        ! -name '*postgresql*' -delete; \
      rm -rf /out/$app/src /out/$app/test /out/$app/.turbo /out/$app/tsconfig*.json /out/$app/vitest*.ts; \
      (cd /out/$app && node -e "require('node:module').createRequire(require.resolve('bullmq'))('ioredis')"); \
    done; \
    rm -rf /out/migrate/src /out/migrate/.turbo /out/migrate/tsconfig*.json; \
    cd /out/api && node --input-type=module -e "await import('./dist/app.module.js')"

# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out/api ./
USER node
EXPOSE 4100
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.API_PORT||4100)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]

# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS worker
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out/worker ./
USER node
CMD ["node", "dist/main.js"]

# ---------------------------------------------------------------------------
# One-shot job: applies pending migrations as the schema owner, then exits.
# Requires DATABASE_MIGRATION_URL.
#
# The image also holds the reference-data seed (permissions, system roles,
# initial plans). It is safe to repeat and needs DATABASE_PLATFORM_URL:
#   node dist/seed.js
FROM ${NODE_IMAGE} AS migrate
ENV NODE_ENV=production \
    CHECKPOINT_DISABLE=1
WORKDIR /app
COPY --from=build --chown=node:node /out/migrate ./
USER node
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]

# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS web
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
# Icons, the share image and the web manifest: a standalone build leaves them out.
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]
