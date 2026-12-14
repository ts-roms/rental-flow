-- Sign-in rules a business sets for its staff: one session at a time, and an
-- idle time-out. Both are on for every business, existing ones included:
-- 15 minutes idle, and a new sign-in ends the person's other staff sessions.
ALTER TABLE "business_settings"
  ADD COLUMN "single_session" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "idle_timeout_seconds" INTEGER DEFAULT 900;

ALTER TABLE "business_settings"
  ADD CONSTRAINT "business_settings_idle_timeout_seconds_check"
    CHECK (idle_timeout_seconds IS NULL OR idle_timeout_seconds BETWEEN 30 AND 86400);

-- When the person last did something in the app. Background requests do not
-- count, so this is kept apart from last_used_at. Sessions already open start
-- their idle clock now.
ALTER TABLE "sessions"
  ADD COLUMN "last_active_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now();
