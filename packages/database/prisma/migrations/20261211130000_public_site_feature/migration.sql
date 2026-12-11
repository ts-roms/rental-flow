-- The public booking site becomes a plan feature, `public_site`, that only
-- Enterprise includes. Plans are data an administrator owns and the seed never
-- rewrites them, so the key is added once here, to the Enterprise plan that
-- exists today. Every other plan loses the site until an administrator adds
-- the feature to it.
UPDATE "subscription_plans"
SET "features" = (
  SELECT jsonb_agg(DISTINCT feature)
  FROM jsonb_array_elements_text(
    (CASE WHEN jsonb_typeof("features") = 'array' THEN "features" ELSE '[]'::jsonb END)
    || '["public_site"]'::jsonb
  ) AS feature
)
WHERE "key" = 'ENTERPRISE';
