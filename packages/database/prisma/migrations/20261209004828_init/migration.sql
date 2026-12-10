-- ---------------------------------------------------------------------------
-- Extensions
--   btree_gist : exclusion constraints that combine equality with range overlap
--   pg_trgm    : trigram indexes for search
--   citext     : case-insensitive text (emails, slugs, domains)
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS citext;

-- ---------------------------------------------------------------------------
-- Runtime role privileges
-- The roles themselves are cluster-level objects created outside migrations
-- (see infrastructure/docker/postgres/init-roles.sh).
--   rentflow_app      : tenant-scoped runtime; row-level security applies
--   rentflow_platform : platform administration; BYPASSRLS
-- Neither role can run DDL. Default privileges make every table and sequence
-- created by later migrations usable by both without a per-table GRANT.
-- ---------------------------------------------------------------------------
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO rentflow_app, rentflow_platform;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO rentflow_app, rentflow_platform;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO rentflow_app, rentflow_platform;

-- CreateTable
CREATE TABLE "platform_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("key")
);

-- platform_settings is platform-level: tenant runtime may read it but never write it.
REVOKE INSERT, UPDATE, DELETE ON "platform_settings" FROM rentflow_app;
