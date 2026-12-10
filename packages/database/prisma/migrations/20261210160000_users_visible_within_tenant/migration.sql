-- Until now the tenant runtime role could read the name and email address of
-- every user on the platform (never credentials), because `users` has no
-- tenant_id to filter on. It may now see only the people connected to the
-- business it is working for:
--
--   * its members,
--   * its customers who have an account, and
--   * anyone who has acted in it (so the name of a former member still shows
--     beside what they did).
--
-- Each branch reads a table that is itself restricted to the current tenant,
-- so with no tenant set no user is visible at all.
--
-- Row-level security is enabled but not forced: the owner (migrations) is not
-- affected, and the platform role bypasses it, as it does everywhere else.

CREATE INDEX "audit_logs_tenant_id_actor_user_id_idx" ON "audit_logs" ("tenant_id", "actor_user_id");

ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;

CREATE POLICY users_within_tenant ON "users"
  FOR SELECT
  TO rentflow_app
  USING (
    EXISTS (SELECT 1 FROM "tenant_memberships" m WHERE m.user_id = "users".id)
    OR EXISTS (SELECT 1 FROM "customers" c WHERE c.user_id = "users".id)
    OR EXISTS (SELECT 1 FROM "audit_logs" a WHERE a.actor_user_id = "users".id)
  );
