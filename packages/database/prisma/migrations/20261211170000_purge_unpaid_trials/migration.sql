-- Permanent removal of a business whose free trial was never paid for.
--
-- Until now nothing could delete a business: payments, the ledger, stock and
-- deposit movements, audit entries and sign-in history refuse UPDATE and
-- DELETE, and that stays true for every business that ever paid. This adds one
-- narrow way round it, for one case: a business that was archived after an
-- unpaid trial and has stayed archived for the configured number of days.
--
--   * `tenant_purges` records each purge. A row there is also what lets the
--     never-delete triggers stand aside, and only for that business's rows.
--   * `purge_unpaid_trial_tenant` is the only thing that writes to it. It runs
--     with the schema owner's rights, checks for itself that the business
--     qualifies, and can be called by the platform role alone.
--   * Stored files are not in the database. Their keys go to
--     `storage_deletions`, which the API works through.

CREATE TABLE "tenant_purges" (
  "tenant_id" UUID NOT NULL,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "registered_at" TIMESTAMPTZ(6) NOT NULL,
  "archived_at" TIMESTAMPTZ(6) NOT NULL,
  "purged_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "users_removed" INTEGER NOT NULL DEFAULT 0,
  "files_queued" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "tenant_purges_pkey" PRIMARY KEY ("tenant_id")
);
CREATE INDEX "tenant_purges_purged_at_idx" ON "tenant_purges" ("purged_at" DESC);

CREATE TABLE "storage_deletions" (
  "storage_key" TEXT NOT NULL,
  "queued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "storage_deletions_pkey" PRIMARY KEY ("storage_key")
);

-- Neither table is a business's: the tenant role gets nothing. The platform
-- role reads the record of purges and works through the file queue; it cannot
-- write a purge record itself.
REVOKE ALL ON "tenant_purges", "storage_deletions" FROM rentflow_app, rentflow_platform;
GRANT SELECT ON "tenant_purges" TO rentflow_platform;
GRANT SELECT, DELETE ON "storage_deletions" TO rentflow_platform;

-- True only while (and after) a business is purged. Callable from the triggers
-- below whoever runs them; it reveals nothing but a yes or no.
CREATE FUNCTION tenant_is_purged(p_tenant uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$ SELECT p_tenant IS NOT NULL AND EXISTS (SELECT 1 FROM tenant_purges WHERE tenant_id = p_tenant) $$;

-- The never-delete triggers, unchanged except that a row belonging to a
-- purged business may be deleted. Updates are refused as before.
CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF TG_OP = 'DELETE' AND tenant_is_purged((to_jsonb(OLD) ->> 'tenant_id')::uuid) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END $$;

CREATE OR REPLACE FUNCTION payments_guard() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF tenant_is_purged(OLD.tenant_id) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'payments are never deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.amount <> OLD.amount OR NEW.currency <> OLD.currency OR NEW.booking_id <> OLD.booking_id
     OR NEW.method <> OLD.method OR NEW.tenant_id <> OLD.tenant_id THEN
    RAISE EXCEPTION 'a payment''s amount, currency, booking and method cannot change'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status <> 'PENDING' AND NEW.status <> OLD.status THEN
    RAISE EXCEPTION 'a payment that has % cannot change status', lower(OLD.status::text)
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION refunds_guard() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF tenant_is_purged(OLD.tenant_id) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'refunds are never deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.amount <> OLD.amount OR NEW.booking_id <> OLD.booking_id
     OR NEW.payment_id IS DISTINCT FROM OLD.payment_id OR NEW.target_type <> OLD.target_type
     OR NEW.charge_id IS DISTINCT FROM OLD.charge_id OR NEW.tenant_id <> OLD.tenant_id THEN
    RAISE EXCEPTION 'a refund''s amount and target cannot change' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status <> 'PENDING' AND NEW.status <> OLD.status THEN
    RAISE EXCEPTION 'a refund that has % cannot change status', lower(OLD.status::text)
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

-- Removes one business completely, if and only if it qualifies:
--
--   * it is archived, and has been for at least `trialPurgeDays` (platform
--     settings, 30 when not set);
--   * its subscription is a trial that ended unpaid (EXPIRED with the trial
--     mark still set);
--   * no subscription payment was ever recorded for it.
--
-- Returns false, changing nothing, when it does not. Everything happens in the
-- caller's transaction: either the whole business goes or none of it.
CREATE FUNCTION purge_unpaid_trial_tenant(p_tenant uuid) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
  AS $$
DECLARE
  v_tenant tenants%ROWTYPE;
  v_days integer;
  v_users uuid[];
  v_files integer;
  v_removed integer := 0;
  v_table text;
  v_column text;
  v_rows bigint;
  v_progress boolean;
  v_blocked boolean;
BEGIN
  -- The schema owner is subject to row-level security like everyone else:
  -- work as this business for the rest of the transaction.
  PERFORM set_config('app.tenant_id', p_tenant::text, true);

  SELECT * INTO v_tenant FROM tenants WHERE id = p_tenant FOR UPDATE;
  IF NOT FOUND OR v_tenant.status <> 'ARCHIVED' OR v_tenant.archived_at IS NULL THEN
    RETURN false;
  END IF;

  SELECT COALESCE((value ->> 'trialPurgeDays')::integer, 30) INTO v_days
  FROM platform_settings WHERE key = 'saas';
  v_days := GREATEST(COALESCE(v_days, 30), 0);
  IF v_tenant.archived_at > now() - make_interval(days => v_days) THEN
    RETURN false;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM subscriptions
    WHERE tenant_id = p_tenant AND status = 'EXPIRED' AND trial_ends_at IS NOT NULL
  ) OR EXISTS (SELECT 1 FROM subscription_payments WHERE tenant_id = p_tenant) THEN
    RETURN false;
  END IF;

  -- People whose only connection to the platform is this business: its
  -- members and its customers with an account. Decided after the rows go.
  SELECT array_agg(DISTINCT user_id) INTO v_users FROM (
    SELECT user_id FROM tenant_memberships WHERE tenant_id = p_tenant
    UNION
    SELECT user_id FROM customers WHERE tenant_id = p_tenant AND user_id IS NOT NULL
  ) AS people;

  -- Files live in object storage; the API deletes what is queued here.
  WITH queued AS (
    INSERT INTO storage_deletions (storage_key)
    SELECT storage_key FROM documents WHERE tenant_id = p_tenant
    UNION
    SELECT storage_key FROM store_images WHERE tenant_id = p_tenant
    ON CONFLICT DO NOTHING
    RETURNING 1
  )
  SELECT count(*) INTO v_files FROM queued;

  -- From here the never-delete triggers stand aside for this business.
  INSERT INTO tenant_purges (tenant_id, slug, name, reason, registered_at, archived_at, files_queued)
  VALUES (p_tenant, v_tenant.slug, v_tenant.name, 'trial_unpaid', v_tenant.created_at,
          v_tenant.archived_at, v_files);

  -- Every table that holds this business's rows, in whatever order the
  -- references between them allow: a table still referenced by another is
  -- left for the next pass.
  LOOP
    v_progress := false;
    v_blocked := false;

    -- A table that refers to itself (subcategories): the referring rows first.
    FOR v_table, v_column IN
      SELECT c.conrelid::regclass::text, a.attname
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
      WHERE c.contype = 'f' AND c.conrelid = c.confrelid
        AND c.connamespace = 'public'::regnamespace AND a.attname <> 'tenant_id'
        AND EXISTS (SELECT 1 FROM pg_attribute t
                    WHERE t.attrelid = c.conrelid AND t.attname = 'tenant_id' AND NOT t.attisdropped)
    LOOP
      BEGIN
        EXECUTE format('DELETE FROM %s WHERE tenant_id = $1 AND %I IS NOT NULL', v_table, v_column)
          USING p_tenant;
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        v_progress := v_progress OR v_rows > 0;
      EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN
        v_blocked := true;
      END;
    END LOOP;

    FOR v_table IN
      SELECT c.table_name FROM information_schema.columns c
      JOIN information_schema.tables t
        ON t.table_schema = c.table_schema AND t.table_name = c.table_name
      WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id'
        AND t.table_type = 'BASE TABLE' AND c.table_name <> 'tenant_purges'
      ORDER BY c.table_name
    LOOP
      BEGIN
        EXECUTE format('DELETE FROM %I WHERE tenant_id = $1', v_table) USING p_tenant;
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        v_progress := v_progress OR v_rows > 0;
      EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN
        v_blocked := true;
      END;
    END LOOP;

    EXIT WHEN NOT v_blocked;
    IF NOT v_progress THEN
      RAISE EXCEPTION 'business % cannot be purged: rows still refer to each other', p_tenant;
    END IF;
  END LOOP;

  DELETE FROM tenants WHERE id = p_tenant;

  -- An account with nothing left on the platform goes too, so the address can
  -- sign up again. Platform administrators and anyone in another business stay.
  IF v_users IS NOT NULL THEN
    DELETE FROM users u
    WHERE u.id = ANY (v_users)
      AND NOT u.is_platform_admin
      AND NOT EXISTS (SELECT 1 FROM tenant_memberships m WHERE m.user_id = u.id)
      AND NOT EXISTS (SELECT 1 FROM customers c WHERE c.user_id = u.id);
    GET DIAGNOSTICS v_removed = ROW_COUNT;
  END IF;

  UPDATE tenant_purges SET users_removed = v_removed WHERE tenant_id = p_tenant;
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION purge_unpaid_trial_tenant(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purge_unpaid_trial_tenant(uuid) TO rentflow_platform;
