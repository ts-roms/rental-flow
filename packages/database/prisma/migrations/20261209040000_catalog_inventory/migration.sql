-- CreateEnum
CREATE TYPE "InventoryModel" AS ENUM ('SERIALIZED', 'QUANTITY', 'RESOURCE');

-- CreateEnum
CREATE TYPE "CatalogStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "AttributeDataType" AS ENUM ('TEXT', 'NUMBER', 'BOOLEAN', 'DATE', 'SELECT', 'MULTI_SELECT');

-- CreateEnum
CREATE TYPE "AttributeScope" AS ENUM ('PRODUCT', 'ASSET', 'BOOKING');

-- CreateEnum
CREATE TYPE "ProductStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ProductLinkType" AS ENUM ('BUNDLE_COMPONENT', 'ACCESSORY', 'ADD_ON');

-- CreateEnum
CREATE TYPE "AssetCondition" AS ENUM ('NEW', 'EXCELLENT', 'GOOD', 'FAIR', 'POOR', 'DAMAGED');

-- CreateEnum
CREATE TYPE "AssetOperationalStatus" AS ENUM ('AVAILABLE', 'MAINTENANCE', 'DAMAGED', 'LOST', 'RETIRED');

-- CreateEnum
CREATE TYPE "InventoryMovementType" AS ENUM ('RECEIPT', 'ADJUSTMENT', 'WRITE_OFF', 'TRANSFER_OUT', 'TRANSFER_IN', 'MARK_UNAVAILABLE', 'MARK_AVAILABLE', 'ASSET_REGISTERED', 'ASSET_STATUS_CHANGED', 'ASSET_RETIRED');

-- CreateEnum
CREATE TYPE "ResourceStatus" AS ENUM ('ACTIVE', 'MAINTENANCE', 'INACTIVE');

-- CreateTable
CREATE TABLE "rental_categories" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "parent_id" UUID,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "inventory_model" "InventoryModel" NOT NULL DEFAULT 'SERIALIZED',
    "status" "CatalogStatus" NOT NULL DEFAULT 'ACTIVE',
    "settings" JSONB NOT NULL DEFAULT '{}',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "rental_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "category_attributes" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "data_type" "AttributeDataType" NOT NULL,
    "scope" "AttributeScope" NOT NULL DEFAULT 'PRODUCT',
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "options" JSONB NOT NULL DEFAULT '[]',
    "validation" JSONB NOT NULL DEFAULT '{}',
    "unit" TEXT NOT NULL DEFAULT '',
    "help_text" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "category_attributes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rental_products" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "sku" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "inventory_model" "InventoryModel" NOT NULL,
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "replacement_value" DECIMAL(12,2),
    "status" "ProductStatus" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "rental_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_variants" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "barcode" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "product_variants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_links" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "linked_product_id" UUID NOT NULL,
    "type" "ProductLinkType" NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID,
    "branch_id" UUID NOT NULL,
    "asset_tag" TEXT NOT NULL,
    "serial_number" TEXT,
    "barcode" TEXT,
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "condition" "AssetCondition" NOT NULL DEFAULT 'GOOD',
    "operational_status" "AssetOperationalStatus" NOT NULL DEFAULT 'AVAILABLE',
    "purchase_date" DATE,
    "purchase_cost" DECIMAL(12,2),
    "replacement_value" DECIMAL(12,2),
    "notes" TEXT NOT NULL DEFAULT '',
    "retired_at" TIMESTAMPTZ(6),
    "retirement_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_conditions" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "condition" "AssetCondition" NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "recorded_by_id" UUID,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_conditions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_balances" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID,
    "branch_id" UUID NOT NULL,
    "quantity_total" INTEGER NOT NULL DEFAULT 0,
    "quantity_unavailable" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "inventory_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_movements" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "type" "InventoryMovementType" NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID,
    "asset_id" UUID,
    "branch_id" UUID NOT NULL,
    "quantity_delta" INTEGER NOT NULL DEFAULT 0,
    "unavailable_delta" INTEGER NOT NULL DEFAULT 0,
    "transfer_id" UUID,
    "reason" TEXT NOT NULL DEFAULT '',
    "details" JSONB NOT NULL DEFAULT '{}',
    "performed_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookable_resources" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "status" "ResourceStatus" NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "bookable_resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resource_schedules" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "resource_id" UUID NOT NULL,
    "day_of_week" SMALLINT NOT NULL,
    "opens_minute" SMALLINT NOT NULL,
    "closes_minute" SMALLINT NOT NULL,
    "slot_minutes" SMALLINT NOT NULL DEFAULT 60,

    CONSTRAINT "resource_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "rental_categories_tenant_id_parent_id_idx" ON "rental_categories"("tenant_id", "parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "rental_categories_tenant_id_slug_key" ON "rental_categories"("tenant_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "rental_categories_tenant_id_id_key" ON "rental_categories"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "category_attributes_tenant_id_category_id_key_key" ON "category_attributes"("tenant_id", "category_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "category_attributes_tenant_id_id_key" ON "category_attributes"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "rental_products_tenant_id_category_id_idx" ON "rental_products"("tenant_id", "category_id");

-- CreateIndex
CREATE INDEX "rental_products_tenant_id_status_idx" ON "rental_products"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "rental_products_tenant_id_slug_key" ON "rental_products"("tenant_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "rental_products_tenant_id_sku_key" ON "rental_products"("tenant_id", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "rental_products_tenant_id_id_key" ON "rental_products"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_tenant_id_product_id_name_key" ON "product_variants"("tenant_id", "product_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_tenant_id_sku_key" ON "product_variants"("tenant_id", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_tenant_id_id_key" ON "product_variants"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_tenant_id_product_id_id_key" ON "product_variants"("tenant_id", "product_id", "id");

-- CreateIndex
CREATE INDEX "product_links_tenant_id_linked_product_id_idx" ON "product_links"("tenant_id", "linked_product_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_links_tenant_id_product_id_linked_product_id_type_key" ON "product_links"("tenant_id", "product_id", "linked_product_id", "type");

-- CreateIndex
CREATE INDEX "assets_tenant_id_product_id_idx" ON "assets"("tenant_id", "product_id");

-- CreateIndex
CREATE INDEX "assets_tenant_id_branch_id_operational_status_idx" ON "assets"("tenant_id", "branch_id", "operational_status");

-- CreateIndex
CREATE INDEX "assets_tenant_id_serial_number_idx" ON "assets"("tenant_id", "serial_number");

-- CreateIndex
CREATE INDEX "assets_tenant_id_barcode_idx" ON "assets"("tenant_id", "barcode");

-- CreateIndex
CREATE UNIQUE INDEX "assets_tenant_id_asset_tag_key" ON "assets"("tenant_id", "asset_tag");

-- CreateIndex
CREATE UNIQUE INDEX "assets_tenant_id_id_key" ON "assets"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "asset_conditions_tenant_id_asset_id_recorded_at_idx" ON "asset_conditions"("tenant_id", "asset_id", "recorded_at");

-- CreateIndex
CREATE INDEX "inventory_balances_tenant_id_branch_id_idx" ON "inventory_balances"("tenant_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_balances_unique_stock" ON "inventory_balances"("tenant_id", "product_id", "variant_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_balances_tenant_id_id_key" ON "inventory_balances"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "inventory_movements_tenant_id_product_id_created_at_idx" ON "inventory_movements"("tenant_id", "product_id", "created_at");

-- CreateIndex
CREATE INDEX "inventory_movements_tenant_id_asset_id_created_at_idx" ON "inventory_movements"("tenant_id", "asset_id", "created_at");

-- CreateIndex
CREATE INDEX "inventory_movements_tenant_id_branch_id_created_at_idx" ON "inventory_movements"("tenant_id", "branch_id", "created_at");

-- CreateIndex
CREATE INDEX "bookable_resources_tenant_id_product_id_idx" ON "bookable_resources"("tenant_id", "product_id");

-- CreateIndex
CREATE INDEX "bookable_resources_tenant_id_branch_id_idx" ON "bookable_resources"("tenant_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "bookable_resources_tenant_id_code_key" ON "bookable_resources"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "bookable_resources_tenant_id_id_key" ON "bookable_resources"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "resource_schedules_tenant_id_resource_id_day_of_week_idx" ON "resource_schedules"("tenant_id", "resource_id", "day_of_week");

-- AddForeignKey
ALTER TABLE "rental_categories" ADD CONSTRAINT "rental_categories_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_categories" ADD CONSTRAINT "rental_categories_tenant_id_parent_id_fkey" FOREIGN KEY ("tenant_id", "parent_id") REFERENCES "rental_categories"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "category_attributes" ADD CONSTRAINT "category_attributes_tenant_id_category_id_fkey" FOREIGN KEY ("tenant_id", "category_id") REFERENCES "rental_categories"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_products" ADD CONSTRAINT "rental_products_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_products" ADD CONSTRAINT "rental_products_tenant_id_category_id_fkey" FOREIGN KEY ("tenant_id", "category_id") REFERENCES "rental_categories"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "rental_products"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_links" ADD CONSTRAINT "product_links_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "rental_products"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_links" ADD CONSTRAINT "product_links_tenant_id_linked_product_id_fkey" FOREIGN KEY ("tenant_id", "linked_product_id") REFERENCES "rental_products"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "rental_products"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_tenant_id_product_id_variant_id_fkey" FOREIGN KEY ("tenant_id", "product_id", "variant_id") REFERENCES "product_variants"("tenant_id", "product_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_conditions" ADD CONSTRAINT "asset_conditions_tenant_id_asset_id_fkey" FOREIGN KEY ("tenant_id", "asset_id") REFERENCES "assets"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_balances" ADD CONSTRAINT "inventory_balances_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "rental_products"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_balances" ADD CONSTRAINT "inventory_balances_tenant_id_product_id_variant_id_fkey" FOREIGN KEY ("tenant_id", "product_id", "variant_id") REFERENCES "product_variants"("tenant_id", "product_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_balances" ADD CONSTRAINT "inventory_balances_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "rental_products"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_tenant_id_product_id_variant_id_fkey" FOREIGN KEY ("tenant_id", "product_id", "variant_id") REFERENCES "product_variants"("tenant_id", "product_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_tenant_id_asset_id_fkey" FOREIGN KEY ("tenant_id", "asset_id") REFERENCES "assets"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookable_resources" ADD CONSTRAINT "bookable_resources_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookable_resources" ADD CONSTRAINT "bookable_resources_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "rental_products"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookable_resources" ADD CONSTRAINT "bookable_resources_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_schedules" ADD CONSTRAINT "resource_schedules_tenant_id_resource_id_fkey" FOREIGN KEY ("tenant_id", "resource_id") REFERENCES "bookable_resources"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ===========================================================================
-- Hand-written: what Prisma cannot express.
-- ===========================================================================

-- "No variant" must be one row per product and branch, so NULL counts as a value.
DROP INDEX "inventory_balances_unique_stock";
CREATE UNIQUE INDEX "inventory_balances_unique_stock"
  ON "inventory_balances" ("tenant_id", "product_id", "variant_id", "branch_id") NULLS NOT DISTINCT;

-- --- Constraints -----------------------------------------------------------
ALTER TABLE "rental_categories"
  ADD CONSTRAINT rental_categories_slug CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 80),
  ADD CONSTRAINT rental_categories_not_own_parent CHECK (parent_id IS NULL OR parent_id <> id);

ALTER TABLE "category_attributes"
  ADD CONSTRAINT category_attributes_key CHECK (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  ADD CONSTRAINT category_attributes_options CHECK (jsonb_typeof(options) = 'array'),
  ADD CONSTRAINT category_attributes_validation CHECK (jsonb_typeof(validation) = 'object');

ALTER TABLE "rental_products"
  ADD CONSTRAINT rental_products_slug CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 120),
  ADD CONSTRAINT rental_products_attributes CHECK (jsonb_typeof(attributes) = 'object'),
  ADD CONSTRAINT rental_products_replacement_value CHECK (replacement_value IS NULL OR replacement_value >= 0);

ALTER TABLE "product_links"
  ADD CONSTRAINT product_links_quantity CHECK (quantity >= 1),
  ADD CONSTRAINT product_links_not_self CHECK (product_id <> linked_product_id);

ALTER TABLE "assets"
  ADD CONSTRAINT assets_attributes CHECK (jsonb_typeof(attributes) = 'object'),
  ADD CONSTRAINT assets_money CHECK (
    (purchase_cost IS NULL OR purchase_cost >= 0) AND
    (replacement_value IS NULL OR replacement_value >= 0)),
  ADD CONSTRAINT assets_retirement CHECK ((operational_status = 'RETIRED') = (retired_at IS NOT NULL));

ALTER TABLE "inventory_balances"
  ADD CONSTRAINT inventory_balances_quantities CHECK (
    quantity_unavailable >= 0 AND quantity_total >= quantity_unavailable);

ALTER TABLE "bookable_resources"
  ADD CONSTRAINT bookable_resources_capacity CHECK (capacity >= 1),
  ADD CONSTRAINT bookable_resources_attributes CHECK (jsonb_typeof(attributes) = 'object');

ALTER TABLE "resource_schedules"
  ADD CONSTRAINT resource_schedules_day CHECK (day_of_week BETWEEN 0 AND 6),
  ADD CONSTRAINT resource_schedules_window CHECK (
    opens_minute >= 0 AND closes_minute <= 1440 AND closes_minute > opens_minute),
  ADD CONSTRAINT resource_schedules_slot CHECK (slot_minutes BETWEEN 5 AND 1440);

-- --- One level of subcategories ---------------------------------------------
CREATE FUNCTION rental_categories_single_level() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF NEW.parent_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM rental_categories p
               WHERE p.tenant_id = NEW.tenant_id AND p.id = NEW.parent_id AND p.parent_id IS NOT NULL) THEN
      RAISE EXCEPTION 'a subcategory cannot have subcategories' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM rental_categories c
               WHERE c.tenant_id = NEW.tenant_id AND c.parent_id = NEW.id) THEN
      RAISE EXCEPTION 'a category with subcategories cannot become a subcategory' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rental_categories_single_level BEFORE INSERT OR UPDATE OF parent_id ON "rental_categories"
  FOR EACH ROW EXECUTE FUNCTION rental_categories_single_level();

-- --- Stock rows must match the product's inventory model --------------------
-- An asset of a quantity product, or a stock count for a court, would make
-- availability meaningless. The application checks first; this holds if it forgets.
CREATE FUNCTION assert_inventory_model() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
DECLARE
  actual "InventoryModel";
BEGIN
  SELECT inventory_model INTO actual FROM rental_products
   WHERE tenant_id = NEW.tenant_id AND id = NEW.product_id;
  IF actual IS DISTINCT FROM TG_ARGV[0]::"InventoryModel" THEN
    RAISE EXCEPTION '% requires a % product', TG_TABLE_NAME, TG_ARGV[0] USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER assets_inventory_model BEFORE INSERT OR UPDATE OF product_id ON "assets"
  FOR EACH ROW EXECUTE FUNCTION assert_inventory_model('SERIALIZED');
CREATE TRIGGER inventory_balances_inventory_model BEFORE INSERT OR UPDATE OF product_id ON "inventory_balances"
  FOR EACH ROW EXECUTE FUNCTION assert_inventory_model('QUANTITY');
CREATE TRIGGER bookable_resources_inventory_model BEFORE INSERT OR UPDATE OF product_id ON "bookable_resources"
  FOR EACH ROW EXECUTE FUNCTION assert_inventory_model('RESOURCE');

-- A product's inventory model cannot change once anything is stocked under it.
CREATE FUNCTION rental_products_model_fixed() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF NEW.inventory_model IS DISTINCT FROM OLD.inventory_model AND (
       EXISTS (SELECT 1 FROM assets WHERE tenant_id = OLD.tenant_id AND product_id = OLD.id)
    OR EXISTS (SELECT 1 FROM inventory_balances WHERE tenant_id = OLD.tenant_id AND product_id = OLD.id)
    OR EXISTS (SELECT 1 FROM bookable_resources WHERE tenant_id = OLD.tenant_id AND product_id = OLD.id)) THEN
    RAISE EXCEPTION 'the inventory model of a stocked product cannot change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rental_products_model_fixed BEFORE UPDATE OF inventory_model ON "rental_products"
  FOR EACH ROW EXECUTE FUNCTION rental_products_model_fixed();

-- --- Append-only history ------------------------------------------------------
CREATE TRIGGER asset_conditions_append_only BEFORE UPDATE OR DELETE ON "asset_conditions"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER inventory_movements_append_only BEFORE UPDATE OR DELETE ON "inventory_movements"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- --- Row-level security ----------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'rental_categories', 'category_attributes', 'rental_products', 'product_variants',
    'product_links', 'assets', 'asset_conditions', 'inventory_balances',
    'inventory_movements', 'bookable_resources', 'resource_schedules'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (tenant_id = app_current_tenant_id())
         WITH CHECK (tenant_id = app_current_tenant_id())', t);
  END LOOP;
END $$;
