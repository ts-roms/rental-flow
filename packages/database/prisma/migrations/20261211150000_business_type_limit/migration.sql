-- How many business types (ready-made categories) a plan allows. NULL means
-- unlimited. A category remembers the template it came from, so the ones that
-- count can be told apart from categories a business made itself.
ALTER TABLE "subscription_plans" ADD COLUMN "max_business_types" INTEGER;
ALTER TABLE "rental_categories" ADD COLUMN "template_key" TEXT;

CREATE INDEX "rental_categories_tenant_id_template_key_idx"
  ON "rental_categories" ("tenant_id", "template_key");

-- Categories already made from a template are marked by the seed, which may
-- read every business's rows; a migration may not (row-level security).

-- Plans are data an administrator owns and the seed never rewrites them, so
-- the starting allowances are set once here, on the plans that exist today.
-- Enterprise stays unlimited, as does any plan an administrator added.
UPDATE "subscription_plans" SET "max_business_types" = 1 WHERE "key" = 'STARTER';
UPDATE "subscription_plans" SET "max_business_types" = 2 WHERE "key" = 'BASIC';
UPDATE "subscription_plans" SET "max_business_types" = 5 WHERE "key" = 'PROFESSIONAL';
