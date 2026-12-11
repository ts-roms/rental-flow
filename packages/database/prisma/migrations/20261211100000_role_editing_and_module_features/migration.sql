-- 1. A business may now change what its built-in roles can do. The time of the
--    change marks the role as its own, so the catalogue sync that runs on every
--    deploy no longer resets it to the template.
ALTER TABLE "roles" ADD COLUMN "customized_at" TIMESTAMPTZ(6);

-- 2. Four modules become plan features: maintenance, online booking, pricing
--    rules and discount codes, and notification wording. Plans are data an
--    administrator owns, so the seed never rewrites them; this adds the new
--    keys once, to the plans that exist today:
--
--      * Starter gets none of them.
--      * Basic gets online booking and pricing rules.
--      * Every other plan (Professional, Enterprise, and any plan an
--        administrator made) gets all four, so nobody on those plans loses a
--        module they could use before.
UPDATE "subscription_plans"
SET "features" = (
  SELECT jsonb_agg(DISTINCT feature)
  FROM jsonb_array_elements_text(
    (CASE WHEN jsonb_typeof("features") = 'array' THEN "features" ELSE '[]'::jsonb END)
    || '["online_booking", "pricing_rules"]'::jsonb
  ) AS feature
)
WHERE "key" = 'BASIC';

UPDATE "subscription_plans"
SET "features" = (
  SELECT jsonb_agg(DISTINCT feature)
  FROM jsonb_array_elements_text(
    (CASE WHEN jsonb_typeof("features") = 'array' THEN "features" ELSE '[]'::jsonb END)
    || '["online_booking", "pricing_rules", "maintenance", "notification_templates"]'::jsonb
  ) AS feature
)
WHERE "key" NOT IN ('STARTER', 'BASIC');
