-- CreateEnum
CREATE TYPE "RateUnit" AS ENUM ('HALF_HOUR', 'HOUR', 'DAY', 'WEEK', 'MONTH', 'FIXED');

-- CreateEnum
CREATE TYPE "PricingRuleType" AS ENUM ('PEAK', 'OFF_PEAK', 'WEEKEND', 'HOLIDAY', 'SEASONAL', 'CUSTOMER', 'LONG_TERM');

-- CreateEnum
CREATE TYPE "AddOnPricingType" AS ENUM ('FLAT', 'PER_HOUR', 'PER_DAY', 'PERCENT');

-- CreateEnum
CREATE TYPE "DiscountType" AS ENUM ('PERCENT', 'FIXED');

-- CreateEnum
CREATE TYPE "DepositType" AS ENUM ('NONE', 'FIXED', 'PERCENT');

-- CreateEnum
CREATE TYPE "LateFeeUnit" AS ENUM ('HOUR', 'DAY');

-- CreateTable
CREATE TABLE "rental_rates" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID,
    "branch_id" UUID,
    "unit" "RateUnit" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "tiers" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "rental_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pricing_rules" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "PricingRuleType" NOT NULL,
    "category_id" UUID,
    "product_id" UUID,
    "branch_id" UUID,
    "conditions" JSONB NOT NULL DEFAULT '{}',
    "adjustment_percent" DECIMAL(6,2) NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pricing_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "add_ons" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "pricing_type" "AddOnPricingType" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "is_mandatory" BOOLEAN NOT NULL DEFAULT false,
    "category_id" UUID,
    "product_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "add_ons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discounts" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "type" "DiscountType" NOT NULL,
    "value" DECIMAL(12,2) NOT NULL,
    "min_subtotal" DECIMAL(12,2),
    "max_uses" INTEGER,
    "used_count" INTEGER NOT NULL DEFAULT 0,
    "valid_from" TIMESTAMPTZ(6),
    "valid_to" TIMESTAMPTZ(6),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "discounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rental_rule_sets" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "category_id" UUID,
    "product_id" UUID,
    "min_duration_minutes" INTEGER,
    "max_duration_minutes" INTEGER,
    "duration_step_minutes" INTEGER,
    "min_lead_minutes" INTEGER,
    "max_advance_days" INTEGER,
    "preparation_minutes" INTEGER,
    "cleaning_minutes" INTEGER,
    "return_buffer_minutes" INTEGER,
    "within_business_hours" BOOLEAN,
    "deposit_type" "DepositType",
    "deposit_value" DECIMAL(12,2),
    "late_fee_grace_minutes" INTEGER,
    "late_fee_unit" "LateFeeUnit",
    "late_fee_amount" DECIMAL(12,2),
    "late_fee_cap" DECIMAL(12,2),
    "cancellation_tiers" JSONB,
    "extension_allowed" BOOLEAN,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "rental_rule_sets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blackout_dates" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "category_id" UUID,
    "product_id" UUID,
    "branch_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "blackout_dates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "rental_rates_tenant_id_branch_id_idx" ON "rental_rates"("tenant_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "rental_rates_unique_scope" ON "rental_rates"("tenant_id", "product_id", "variant_id", "branch_id", "unit") NULLS NOT DISTINCT;

-- CreateIndex
CREATE INDEX "pricing_rules_tenant_id_is_active_idx" ON "pricing_rules"("tenant_id", "is_active");

-- CreateIndex
CREATE INDEX "pricing_rules_tenant_id_product_id_idx" ON "pricing_rules"("tenant_id", "product_id");

-- CreateIndex
CREATE INDEX "pricing_rules_tenant_id_category_id_idx" ON "pricing_rules"("tenant_id", "category_id");

-- CreateIndex
CREATE INDEX "pricing_rules_tenant_id_branch_id_idx" ON "pricing_rules"("tenant_id", "branch_id");

-- CreateIndex
CREATE INDEX "add_ons_tenant_id_product_id_idx" ON "add_ons"("tenant_id", "product_id");

-- CreateIndex
CREATE INDEX "add_ons_tenant_id_category_id_idx" ON "add_ons"("tenant_id", "category_id");

-- CreateIndex
CREATE UNIQUE INDEX "add_ons_tenant_id_name_key" ON "add_ons"("tenant_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "discounts_tenant_id_code_key" ON "discounts"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "rental_rule_sets_unique_scope" ON "rental_rule_sets"("tenant_id", "category_id", "product_id") NULLS NOT DISTINCT;

-- CreateIndex
CREATE INDEX "blackout_dates_tenant_id_start_date_end_date_idx" ON "blackout_dates"("tenant_id", "start_date", "end_date");

-- AddForeignKey
ALTER TABLE "rental_rates" ADD CONSTRAINT "rental_rates_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_rates" ADD CONSTRAINT "rental_rates_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "rental_products"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_rates" ADD CONSTRAINT "rental_rates_tenant_id_product_id_variant_id_fkey" FOREIGN KEY ("tenant_id", "product_id", "variant_id") REFERENCES "product_variants"("tenant_id", "product_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_rates" ADD CONSTRAINT "rental_rates_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pricing_rules" ADD CONSTRAINT "pricing_rules_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pricing_rules" ADD CONSTRAINT "pricing_rules_tenant_id_category_id_fkey" FOREIGN KEY ("tenant_id", "category_id") REFERENCES "rental_categories"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pricing_rules" ADD CONSTRAINT "pricing_rules_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "rental_products"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pricing_rules" ADD CONSTRAINT "pricing_rules_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "add_ons" ADD CONSTRAINT "add_ons_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "add_ons" ADD CONSTRAINT "add_ons_tenant_id_category_id_fkey" FOREIGN KEY ("tenant_id", "category_id") REFERENCES "rental_categories"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "add_ons" ADD CONSTRAINT "add_ons_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "rental_products"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discounts" ADD CONSTRAINT "discounts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_rule_sets" ADD CONSTRAINT "rental_rule_sets_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_rule_sets" ADD CONSTRAINT "rental_rule_sets_tenant_id_category_id_fkey" FOREIGN KEY ("tenant_id", "category_id") REFERENCES "rental_categories"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_rule_sets" ADD CONSTRAINT "rental_rule_sets_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "rental_products"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blackout_dates" ADD CONSTRAINT "blackout_dates_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blackout_dates" ADD CONSTRAINT "blackout_dates_tenant_id_category_id_fkey" FOREIGN KEY ("tenant_id", "category_id") REFERENCES "rental_categories"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blackout_dates" ADD CONSTRAINT "blackout_dates_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "rental_products"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blackout_dates" ADD CONSTRAINT "blackout_dates_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- =============================================================================
-- Hand-written: what Prisma cannot express.
-- =============================================================================

-- --- Value rules --------------------------------------------------------------
ALTER TABLE "rental_rates"
  ADD CONSTRAINT rental_rates_amount_check CHECK (amount >= 0),
  ADD CONSTRAINT rental_rates_tiers_check CHECK (jsonb_typeof(tiers) = 'array');

ALTER TABLE "pricing_rules"
  ADD CONSTRAINT pricing_rules_percent_check CHECK (adjustment_percent >= -100 AND adjustment_percent <= 1000),
  ADD CONSTRAINT pricing_rules_scope_check CHECK (category_id IS NULL OR product_id IS NULL),
  ADD CONSTRAINT pricing_rules_conditions_check CHECK (jsonb_typeof(conditions) = 'object');

ALTER TABLE "add_ons"
  ADD CONSTRAINT add_ons_amount_check CHECK (amount >= 0 AND (pricing_type <> 'PERCENT' OR amount <= 100)),
  ADD CONSTRAINT add_ons_scope_check CHECK (category_id IS NULL OR product_id IS NULL);

ALTER TABLE "discounts"
  ADD CONSTRAINT discounts_code_check CHECK (code = upper(code) AND length(code) BETWEEN 3 AND 32),
  ADD CONSTRAINT discounts_value_check CHECK (value > 0 AND (type <> 'PERCENT' OR value <= 100)),
  ADD CONSTRAINT discounts_min_subtotal_check CHECK (min_subtotal IS NULL OR min_subtotal >= 0),
  ADD CONSTRAINT discounts_uses_check CHECK (used_count >= 0 AND (max_uses IS NULL OR (max_uses > 0 AND used_count <= max_uses))),
  ADD CONSTRAINT discounts_window_check CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);

ALTER TABLE "rental_rule_sets"
  ADD CONSTRAINT rental_rule_sets_scope_check CHECK (category_id IS NULL OR product_id IS NULL),
  ADD CONSTRAINT rental_rule_sets_duration_check CHECK (
        (min_duration_minutes IS NULL OR min_duration_minutes > 0)
    AND (max_duration_minutes IS NULL OR max_duration_minutes > 0)
    AND (min_duration_minutes IS NULL OR max_duration_minutes IS NULL OR max_duration_minutes >= min_duration_minutes)
    AND (duration_step_minutes IS NULL OR duration_step_minutes > 0)),
  ADD CONSTRAINT rental_rule_sets_non_negative_check CHECK (
        COALESCE(min_lead_minutes, 0) >= 0 AND COALESCE(max_advance_days, 1) > 0
    AND COALESCE(preparation_minutes, 0) >= 0 AND COALESCE(cleaning_minutes, 0) >= 0
    AND COALESCE(return_buffer_minutes, 0) >= 0 AND COALESCE(late_fee_grace_minutes, 0) >= 0
    AND COALESCE(deposit_value, 0) >= 0 AND COALESCE(late_fee_amount, 0) >= 0
    AND COALESCE(late_fee_cap, 0) >= 0),
  ADD CONSTRAINT rental_rule_sets_deposit_percent_check CHECK (
        deposit_type IS DISTINCT FROM 'PERCENT' OR deposit_value IS NULL OR deposit_value <= 100),
  ADD CONSTRAINT rental_rule_sets_tiers_check CHECK (
        cancellation_tiers IS NULL OR jsonb_typeof(cancellation_tiers) = 'array');

ALTER TABLE "blackout_dates"
  ADD CONSTRAINT blackout_dates_range_check CHECK (end_date >= start_date),
  ADD CONSTRAINT blackout_dates_scope_check CHECK (category_id IS NULL OR product_id IS NULL);

-- --- Row-level security ----------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'rental_rates', 'pricing_rules', 'add_ons', 'discounts', 'rental_rule_sets', 'blackout_dates'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (tenant_id = app_current_tenant_id())
         WITH CHECK (tenant_id = app_current_tenant_id())', t);
  END LOOP;
END $$;
