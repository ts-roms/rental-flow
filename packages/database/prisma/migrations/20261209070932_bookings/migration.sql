-- CreateEnum
CREATE TYPE "CustomerType" AS ENUM ('INDIVIDUAL', 'COMPANY');

-- CreateEnum
CREATE TYPE "CustomerStatus" AS ENUM ('ACTIVE', 'BLOCKED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('DRAFT', 'PENDING', 'CONFIRMED', 'CHECKED_OUT', 'COMPLETED', 'CANCELLED', 'REJECTED', 'EXPIRED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "BookingChannel" AS ENUM ('ONLINE', 'STAFF', 'WALK_IN', 'API');

-- CreateEnum
CREATE TYPE "AllocationKind" AS ENUM ('ASSET', 'RESOURCE', 'QUANTITY', 'BLOCK');

-- CreateTable
CREATE TABLE "customers" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "user_id" UUID,
    "type" "CustomerType" NOT NULL DEFAULT 'INDIVIDUAL',
    "first_name" TEXT NOT NULL,
    "last_name" TEXT NOT NULL DEFAULT '',
    "company_name" TEXT NOT NULL DEFAULT '',
    "email" CITEXT,
    "phone" TEXT NOT NULL DEFAULT '',
    "group_tag" TEXT,
    "status" "CustomerStatus" NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "customer_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "channel" "BookingChannel" NOT NULL,
    "status" "BookingStatus" NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "rental_charges" DECIMAL(12,2) NOT NULL,
    "deposit_amount" DECIMAL(12,2) NOT NULL,
    "total_amount" DECIMAL(12,2) NOT NULL,
    "discount_id" UUID,
    "discount_code" TEXT,
    "discount_counted" BOOLEAN NOT NULL DEFAULT false,
    "hold_expires_at" TIMESTAMPTZ(6),
    "recurrence_id" UUID,
    "customer_note" TEXT NOT NULL DEFAULT '',
    "cancellation_reason" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "confirmed_at" TIMESTAMPTZ(6),
    "closed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_items" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID,
    "quantity" INTEGER NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "rental_charges" DECIMAL(12,2) NOT NULL,
    "deposit_amount" DECIMAL(12,2) NOT NULL,
    "total_amount" DECIMAL(12,2) NOT NULL,
    "pricing_snapshot" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "booking_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_allocations" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "booking_item_id" UUID,
    "kind" "AllocationKind" NOT NULL,
    "asset_id" UUID,
    "resource_id" UUID,
    "balance_id" UUID,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "reason" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "released_at" TIMESTAMPTZ(6),

    CONSTRAINT "booking_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_status_history" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "from_status" "BookingStatus",
    "to_status" "BookingStatus" NOT NULL,
    "actor_id" UUID,
    "reason" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_notes" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "author_id" UUID,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customers_tenant_id_last_name_first_name_idx" ON "customers"("tenant_id", "last_name", "first_name");

-- CreateIndex
CREATE INDEX "customers_tenant_id_phone_idx" ON "customers"("tenant_id", "phone");

-- CreateIndex
CREATE UNIQUE INDEX "customers_tenant_id_email_key" ON "customers"("tenant_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "customers_tenant_id_id_key" ON "customers"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "bookings_tenant_id_status_starts_at_idx" ON "bookings"("tenant_id", "status", "starts_at");

-- CreateIndex
CREATE INDEX "bookings_tenant_id_branch_id_starts_at_idx" ON "bookings"("tenant_id", "branch_id", "starts_at");

-- CreateIndex
CREATE INDEX "bookings_tenant_id_customer_id_starts_at_idx" ON "bookings"("tenant_id", "customer_id", "starts_at");

-- CreateIndex
CREATE INDEX "bookings_tenant_id_recurrence_id_idx" ON "bookings"("tenant_id", "recurrence_id");

-- CreateIndex
CREATE INDEX "bookings_status_hold_expires_at_idx" ON "bookings"("status", "hold_expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_tenant_id_reference_key" ON "bookings"("tenant_id", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_tenant_id_id_key" ON "bookings"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "booking_items_tenant_id_booking_id_idx" ON "booking_items"("tenant_id", "booking_id");

-- CreateIndex
CREATE INDEX "booking_items_tenant_id_product_id_starts_at_idx" ON "booking_items"("tenant_id", "product_id", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "booking_items_tenant_id_id_key" ON "booking_items"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "booking_allocations_tenant_id_booking_item_id_idx" ON "booking_allocations"("tenant_id", "booking_item_id");

-- CreateIndex
CREATE INDEX "booking_allocations_tenant_id_asset_id_starts_at_idx" ON "booking_allocations"("tenant_id", "asset_id", "starts_at");

-- CreateIndex
CREATE INDEX "booking_allocations_tenant_id_resource_id_starts_at_idx" ON "booking_allocations"("tenant_id", "resource_id", "starts_at");

-- CreateIndex
CREATE INDEX "booking_allocations_tenant_id_balance_id_starts_at_idx" ON "booking_allocations"("tenant_id", "balance_id", "starts_at");

-- CreateIndex
CREATE INDEX "booking_status_history_tenant_id_booking_id_created_at_idx" ON "booking_status_history"("tenant_id", "booking_id", "created_at");

-- CreateIndex
CREATE INDEX "booking_notes_tenant_id_booking_id_created_at_idx" ON "booking_notes"("tenant_id", "booking_id", "created_at");

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_items" ADD CONSTRAINT "booking_items_tenant_id_booking_id_fkey" FOREIGN KEY ("tenant_id", "booking_id") REFERENCES "bookings"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_items" ADD CONSTRAINT "booking_items_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "rental_products"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_items" ADD CONSTRAINT "booking_items_tenant_id_product_id_variant_id_fkey" FOREIGN KEY ("tenant_id", "product_id", "variant_id") REFERENCES "product_variants"("tenant_id", "product_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_allocations" ADD CONSTRAINT "booking_allocations_tenant_id_booking_item_id_fkey" FOREIGN KEY ("tenant_id", "booking_item_id") REFERENCES "booking_items"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_allocations" ADD CONSTRAINT "booking_allocations_tenant_id_asset_id_fkey" FOREIGN KEY ("tenant_id", "asset_id") REFERENCES "assets"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_allocations" ADD CONSTRAINT "booking_allocations_tenant_id_resource_id_fkey" FOREIGN KEY ("tenant_id", "resource_id") REFERENCES "bookable_resources"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_allocations" ADD CONSTRAINT "booking_allocations_tenant_id_balance_id_fkey" FOREIGN KEY ("tenant_id", "balance_id") REFERENCES "inventory_balances"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- AddForeignKey
ALTER TABLE "booking_status_history" ADD CONSTRAINT "booking_status_history_tenant_id_booking_id_fkey" FOREIGN KEY ("tenant_id", "booking_id") REFERENCES "bookings"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_notes" ADD CONSTRAINT "booking_notes_tenant_id_booking_id_fkey" FOREIGN KEY ("tenant_id", "booking_id") REFERENCES "bookings"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- =============================================================================
-- Hand-written from here: what Prisma cannot express.
-- =============================================================================

-- --- Checks --------------------------------------------------------------------
ALTER TABLE "customers"
  ADD CONSTRAINT customers_name_check CHECK (length(btrim(first_name)) > 0);

ALTER TABLE "bookings"
  ADD CONSTRAINT bookings_period_check CHECK (ends_at > starts_at),
  ADD CONSTRAINT bookings_amounts_check CHECK (
    rental_charges >= 0 AND deposit_amount >= 0 AND total_amount >= 0);

ALTER TABLE "booking_items"
  ADD CONSTRAINT booking_items_period_check CHECK (ends_at > starts_at),
  ADD CONSTRAINT booking_items_quantity_check CHECK (quantity > 0),
  ADD CONSTRAINT booking_items_amounts_check CHECK (
    rental_charges >= 0 AND deposit_amount >= 0 AND total_amount >= 0);

ALTER TABLE "booking_allocations"
  ADD CONSTRAINT booking_allocations_period_check CHECK (ends_at > starts_at),
  ADD CONSTRAINT booking_allocations_quantity_check CHECK (quantity > 0),
  -- Exactly one target, of the kind the row says it is.
  ADD CONSTRAINT booking_allocations_target_check CHECK (
    (kind = 'ASSET'    AND asset_id IS NOT NULL AND resource_id IS NULL AND balance_id IS NULL AND quantity = 1 AND booking_item_id IS NOT NULL) OR
    (kind = 'RESOURCE' AND resource_id IS NOT NULL AND asset_id IS NULL AND balance_id IS NULL AND quantity = 1 AND booking_item_id IS NOT NULL) OR
    (kind = 'QUANTITY' AND balance_id IS NOT NULL AND asset_id IS NULL AND resource_id IS NULL AND booking_item_id IS NOT NULL) OR
    (kind = 'BLOCK'    AND booking_item_id IS NULL AND balance_id IS NULL AND quantity = 1
                       AND ((asset_id IS NOT NULL) <> (resource_id IS NOT NULL)))
  );

-- --- Double-booking -------------------------------------------------------------
-- The database itself refuses two active allocations of one asset, or of one
-- resource, whose times overlap. Application code checks first so it can give a
-- helpful answer; these constraints are what make the guarantee hold under
-- concurrent requests. Ranges are half-open, so back-to-back bookings are fine.
ALTER TABLE "booking_allocations"
  ADD CONSTRAINT booking_allocations_no_asset_overlap
  EXCLUDE USING gist (
    tenant_id WITH =, asset_id WITH =, tstzrange(starts_at, ends_at) WITH &&
  ) WHERE (active AND asset_id IS NOT NULL);

ALTER TABLE "booking_allocations"
  ADD CONSTRAINT booking_allocations_no_resource_overlap
  EXCLUDE USING gist (
    tenant_id WITH =, resource_id WITH =, tstzrange(starts_at, ends_at) WITH &&
  ) WHERE (active AND resource_id IS NOT NULL);

-- Quantity stock may overlap up to the units held, which an exclusion
-- constraint cannot express. The allocation transaction locks the
-- inventory_balances row and checks peak concurrent use before inserting.

-- --- Row-level security ----------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'customers', 'bookings', 'booking_items', 'booking_allocations',
    'booking_status_history', 'booking_notes'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (tenant_id = app_current_tenant_id())
         WITH CHECK (tenant_id = app_current_tenant_id())', t);
  END LOOP;
END $$;
