-- CreateEnum
CREATE TYPE "DocumentKind" AS ENUM ('CONTRACT', 'INSPECTION_PHOTO', 'CUSTOMER_DOCUMENT', 'BOOKING_ATTACHMENT');

-- CreateEnum
CREATE TYPE "DocumentStatus" AS ENUM ('PENDING', 'READY');

-- CreateEnum
CREATE TYPE "DocumentTemplateType" AS ENUM ('RENTAL_AGREEMENT');

-- CreateEnum
CREATE TYPE "CustomerDocumentType" AS ENUM ('GOVERNMENT_ID', 'DRIVERS_LICENSE', 'PASSPORT', 'PROOF_OF_ADDRESS', 'OTHER');

-- CreateEnum
CREATE TYPE "RentalStatus" AS ENUM ('ACTIVE', 'RETURNED');

-- CreateEnum
CREATE TYPE "RentalChargeType" AS ENUM ('EXTENSION', 'LATE_FEE', 'DAMAGE', 'MISSING_ITEM', 'SERVICE');

-- CreateEnum
CREATE TYPE "RentalChargeStatus" AS ENUM ('PENDING', 'WAIVED');

-- CreateEnum
CREATE TYPE "ContractStatus" AS ENUM ('ISSUED', 'ACKNOWLEDGED', 'VOID');

-- CreateEnum
CREATE TYPE "InspectionType" AS ENUM ('CHECK_OUT', 'CHECK_IN');

-- CreateEnum
CREATE TYPE "InspectionResult" AS ENUM ('OK', 'ISSUE', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "DamageSeverity" AS ENUM ('MINOR', 'MODERATE', 'MAJOR', 'TOTAL_LOSS');

-- CreateEnum
CREATE TYPE "DamageStatus" AS ENUM ('REPORTED', 'RESOLVED');

-- CreateTable
CREATE TABLE "documents" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "kind" "DocumentKind" NOT NULL,
    "status" "DocumentStatus" NOT NULL DEFAULT 'PENDING',
    "storage_key" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "checksum" TEXT,
    "booking_id" UUID,
    "customer_id" UUID,
    "uploaded_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ready_at" TIMESTAMPTZ(6),

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_downloads" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "user_id" UUID,
    "ip_address" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_downloads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_templates" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "type" "DocumentTemplateType" NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "body" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_documents" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "type" "CustomerDocumentType" NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "reference_hint" TEXT NOT NULL DEFAULT '',
    "expires_on" DATE,
    "verified_at" TIMESTAMPTZ(6),
    "verified_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rental_transactions" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "status" "RentalStatus" NOT NULL DEFAULT 'ACTIVE',
    "checked_out_at" TIMESTAMPTZ(6) NOT NULL,
    "due_at" TIMESTAMPTZ(6) NOT NULL,
    "returned_at" TIMESTAMPTZ(6),
    "checked_out_by_id" UUID,
    "checked_in_by_id" UUID,
    "without_contract" BOOLEAN NOT NULL DEFAULT false,
    "check_out_notes" TEXT NOT NULL DEFAULT '',
    "check_in_notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "rental_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rental_items" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "rental_id" UUID NOT NULL,
    "booking_item_id" UUID NOT NULL,
    "asset_id" UUID,
    "resource_id" UUID,
    "balance_id" UUID,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "quantity_damaged" INTEGER NOT NULL DEFAULT 0,
    "quantity_missing" INTEGER NOT NULL DEFAULT 0,
    "out_readings" JSONB NOT NULL DEFAULT '{}',
    "in_readings" JSONB,
    "out_condition" "AssetCondition",
    "in_condition" "AssetCondition",
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "rental_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rental_extensions" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "rental_id" UUID NOT NULL,
    "previous_due_at" TIMESTAMPTZ(6) NOT NULL,
    "new_due_at" TIMESTAMPTZ(6) NOT NULL,
    "price_delta" DECIMAL(12,2) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "charge_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rental_extensions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rental_charges" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "rental_id" UUID NOT NULL,
    "type" "RentalChargeType" NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "status" "RentalChargeStatus" NOT NULL DEFAULT 'PENDING',
    "waived_reason" TEXT NOT NULL DEFAULT '',
    "waived_by_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "rental_charges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rental_contracts" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "template_id" UUID NOT NULL,
    "template_version" INTEGER NOT NULL,
    "document_id" UUID NOT NULL,
    "status" "ContractStatus" NOT NULL DEFAULT 'ISSUED',
    "acknowledged_at" TIMESTAMPTZ(6),
    "acknowledgment" JSONB,
    "signature_provider" TEXT NOT NULL DEFAULT 'none',
    "signature_ref" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rental_contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspections" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "rental_id" UUID NOT NULL,
    "rental_item_id" UUID NOT NULL,
    "asset_id" UUID,
    "type" "InspectionType" NOT NULL,
    "condition" "AssetCondition",
    "notes" TEXT NOT NULL DEFAULT '',
    "performed_by_id" UUID,
    "performed_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "inspections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection_items" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "inspection_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "result" "InspectionResult" NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "inspection_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection_photos" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "inspection_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,

    CONSTRAINT "inspection_photos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "damage_reports" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "rental_id" UUID NOT NULL,
    "inspection_id" UUID NOT NULL,
    "asset_id" UUID,
    "severity" "DamageSeverity" NOT NULL,
    "description" TEXT NOT NULL,
    "estimated_cost" DECIMAL(12,2),
    "charge_id" UUID,
    "status" "DamageStatus" NOT NULL DEFAULT 'REPORTED',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "damage_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "documents_storage_key_key" ON "documents"("storage_key");

-- CreateIndex
CREATE INDEX "documents_tenant_id_booking_id_kind_idx" ON "documents"("tenant_id", "booking_id", "kind");

-- CreateIndex
CREATE INDEX "documents_tenant_id_customer_id_idx" ON "documents"("tenant_id", "customer_id");

-- CreateIndex
CREATE INDEX "documents_status_created_at_idx" ON "documents"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "documents_tenant_id_id_key" ON "documents"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "document_downloads_tenant_id_document_id_created_at_idx" ON "document_downloads"("tenant_id", "document_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "document_templates_tenant_id_type_version_key" ON "document_templates"("tenant_id", "type", "version");

-- CreateIndex
CREATE UNIQUE INDEX "document_templates_tenant_id_id_key" ON "document_templates"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "customer_documents_tenant_id_customer_id_idx" ON "customer_documents"("tenant_id", "customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_documents_tenant_id_document_id_key" ON "customer_documents"("tenant_id", "document_id");

-- CreateIndex
CREATE INDEX "rental_transactions_tenant_id_status_due_at_idx" ON "rental_transactions"("tenant_id", "status", "due_at");

-- CreateIndex
CREATE INDEX "rental_transactions_tenant_id_branch_id_status_idx" ON "rental_transactions"("tenant_id", "branch_id", "status");

-- CreateIndex
CREATE INDEX "rental_transactions_tenant_id_customer_id_idx" ON "rental_transactions"("tenant_id", "customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "rental_transactions_tenant_id_booking_id_key" ON "rental_transactions"("tenant_id", "booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "rental_transactions_tenant_id_id_key" ON "rental_transactions"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "rental_items_tenant_id_rental_id_idx" ON "rental_items"("tenant_id", "rental_id");

-- CreateIndex
CREATE INDEX "rental_items_tenant_id_asset_id_idx" ON "rental_items"("tenant_id", "asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "rental_items_tenant_id_id_key" ON "rental_items"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "rental_extensions_tenant_id_rental_id_created_at_idx" ON "rental_extensions"("tenant_id", "rental_id", "created_at");

-- CreateIndex
CREATE INDEX "rental_charges_tenant_id_rental_id_idx" ON "rental_charges"("tenant_id", "rental_id");

-- CreateIndex
CREATE UNIQUE INDEX "rental_charges_tenant_id_id_key" ON "rental_charges"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "rental_contracts_tenant_id_booking_id_created_at_idx" ON "rental_contracts"("tenant_id", "booking_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "rental_contracts_tenant_id_number_key" ON "rental_contracts"("tenant_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "rental_contracts_tenant_id_document_id_key" ON "rental_contracts"("tenant_id", "document_id");

-- CreateIndex
CREATE INDEX "inspections_tenant_id_rental_id_idx" ON "inspections"("tenant_id", "rental_id");

-- CreateIndex
CREATE INDEX "inspections_tenant_id_asset_id_performed_at_idx" ON "inspections"("tenant_id", "asset_id", "performed_at");

-- CreateIndex
CREATE UNIQUE INDEX "inspections_tenant_id_id_key" ON "inspections"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "inspection_items_tenant_id_inspection_id_idx" ON "inspection_items"("tenant_id", "inspection_id");

-- CreateIndex
CREATE INDEX "inspection_photos_tenant_id_inspection_id_idx" ON "inspection_photos"("tenant_id", "inspection_id");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_photos_tenant_id_document_id_key" ON "inspection_photos"("tenant_id", "document_id");

-- CreateIndex
CREATE INDEX "damage_reports_tenant_id_rental_id_idx" ON "damage_reports"("tenant_id", "rental_id");

-- CreateIndex
CREATE INDEX "damage_reports_tenant_id_asset_id_created_at_idx" ON "damage_reports"("tenant_id", "asset_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "damage_reports_tenant_id_charge_id_key" ON "damage_reports"("tenant_id", "charge_id");

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_tenant_id_booking_id_fkey" FOREIGN KEY ("tenant_id", "booking_id") REFERENCES "bookings"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_downloads" ADD CONSTRAINT "document_downloads_tenant_id_document_id_fkey" FOREIGN KEY ("tenant_id", "document_id") REFERENCES "documents"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_templates" ADD CONSTRAINT "document_templates_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_documents" ADD CONSTRAINT "customer_documents_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_documents" ADD CONSTRAINT "customer_documents_tenant_id_document_id_fkey" FOREIGN KEY ("tenant_id", "document_id") REFERENCES "documents"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_transactions" ADD CONSTRAINT "rental_transactions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_transactions" ADD CONSTRAINT "rental_transactions_tenant_id_booking_id_fkey" FOREIGN KEY ("tenant_id", "booking_id") REFERENCES "bookings"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_transactions" ADD CONSTRAINT "rental_transactions_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_transactions" ADD CONSTRAINT "rental_transactions_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_items" ADD CONSTRAINT "rental_items_tenant_id_rental_id_fkey" FOREIGN KEY ("tenant_id", "rental_id") REFERENCES "rental_transactions"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_items" ADD CONSTRAINT "rental_items_tenant_id_booking_item_id_fkey" FOREIGN KEY ("tenant_id", "booking_item_id") REFERENCES "booking_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_items" ADD CONSTRAINT "rental_items_tenant_id_asset_id_fkey" FOREIGN KEY ("tenant_id", "asset_id") REFERENCES "assets"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_items" ADD CONSTRAINT "rental_items_tenant_id_resource_id_fkey" FOREIGN KEY ("tenant_id", "resource_id") REFERENCES "bookable_resources"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_items" ADD CONSTRAINT "rental_items_tenant_id_balance_id_fkey" FOREIGN KEY ("tenant_id", "balance_id") REFERENCES "inventory_balances"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_extensions" ADD CONSTRAINT "rental_extensions_tenant_id_rental_id_fkey" FOREIGN KEY ("tenant_id", "rental_id") REFERENCES "rental_transactions"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_charges" ADD CONSTRAINT "rental_charges_tenant_id_rental_id_fkey" FOREIGN KEY ("tenant_id", "rental_id") REFERENCES "rental_transactions"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_contracts" ADD CONSTRAINT "rental_contracts_tenant_id_booking_id_fkey" FOREIGN KEY ("tenant_id", "booking_id") REFERENCES "bookings"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_contracts" ADD CONSTRAINT "rental_contracts_tenant_id_template_id_fkey" FOREIGN KEY ("tenant_id", "template_id") REFERENCES "document_templates"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_contracts" ADD CONSTRAINT "rental_contracts_tenant_id_document_id_fkey" FOREIGN KEY ("tenant_id", "document_id") REFERENCES "documents"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_tenant_id_rental_id_fkey" FOREIGN KEY ("tenant_id", "rental_id") REFERENCES "rental_transactions"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_tenant_id_rental_item_id_fkey" FOREIGN KEY ("tenant_id", "rental_item_id") REFERENCES "rental_items"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_tenant_id_asset_id_fkey" FOREIGN KEY ("tenant_id", "asset_id") REFERENCES "assets"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_items" ADD CONSTRAINT "inspection_items_tenant_id_inspection_id_fkey" FOREIGN KEY ("tenant_id", "inspection_id") REFERENCES "inspections"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_photos" ADD CONSTRAINT "inspection_photos_tenant_id_inspection_id_fkey" FOREIGN KEY ("tenant_id", "inspection_id") REFERENCES "inspections"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_photos" ADD CONSTRAINT "inspection_photos_tenant_id_document_id_fkey" FOREIGN KEY ("tenant_id", "document_id") REFERENCES "documents"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "damage_reports" ADD CONSTRAINT "damage_reports_tenant_id_rental_id_fkey" FOREIGN KEY ("tenant_id", "rental_id") REFERENCES "rental_transactions"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "damage_reports" ADD CONSTRAINT "damage_reports_tenant_id_inspection_id_fkey" FOREIGN KEY ("tenant_id", "inspection_id") REFERENCES "inspections"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "damage_reports" ADD CONSTRAINT "damage_reports_tenant_id_asset_id_fkey" FOREIGN KEY ("tenant_id", "asset_id") REFERENCES "assets"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "damage_reports" ADD CONSTRAINT "damage_reports_tenant_id_charge_id_fkey" FOREIGN KEY ("tenant_id", "charge_id") REFERENCES "rental_charges"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =============================================================================
-- Hand-written from here: what Prisma cannot express.
-- =============================================================================

-- --- Checks --------------------------------------------------------------------
ALTER TABLE "documents"
  ADD CONSTRAINT documents_size_check CHECK (size_bytes > 0),
  -- Every file belongs to exactly one booking or one customer.
  ADD CONSTRAINT documents_owner_check CHECK (num_nonnulls(booking_id, customer_id) = 1),
  ADD CONSTRAINT documents_owner_kind_check CHECK (
    (kind = 'CUSTOMER_DOCUMENT') = (customer_id IS NOT NULL)),
  ADD CONSTRAINT documents_ready_check CHECK ((status = 'READY') = (ready_at IS NOT NULL));

ALTER TABLE "document_templates"
  ADD CONSTRAINT document_templates_version_check CHECK (version > 0);

-- One wording in force per type.
CREATE UNIQUE INDEX document_templates_one_active
  ON "document_templates" (tenant_id, type) WHERE is_active;

ALTER TABLE "rental_transactions"
  ADD CONSTRAINT rental_transactions_due_check CHECK (due_at > checked_out_at),
  ADD CONSTRAINT rental_transactions_returned_check CHECK (
    (status = 'RETURNED') = (returned_at IS NOT NULL)
    AND (returned_at IS NULL OR returned_at >= checked_out_at));

ALTER TABLE "rental_items"
  ADD CONSTRAINT rental_items_quantity_check CHECK (
    quantity > 0 AND quantity_damaged >= 0 AND quantity_missing >= 0
    AND quantity_damaged + quantity_missing <= quantity),
  -- Exactly one thing went out per row; only counted stock goes out in numbers.
  ADD CONSTRAINT rental_items_target_check CHECK (
    num_nonnulls(asset_id, resource_id, balance_id) = 1
    AND (balance_id IS NOT NULL OR (quantity = 1 AND quantity_damaged = 0 AND quantity_missing = 0)));

-- A unit is out on one rental at a time.
CREATE UNIQUE INDEX rental_items_asset_out_once
  ON "rental_items" (tenant_id, asset_id) WHERE asset_id IS NOT NULL AND in_readings IS NULL;

ALTER TABLE "rental_extensions"
  ADD CONSTRAINT rental_extensions_later_check CHECK (new_due_at > previous_due_at),
  ADD CONSTRAINT rental_extensions_price_check CHECK (price_delta >= 0);

ALTER TABLE "rental_charges"
  ADD CONSTRAINT rental_charges_amount_check CHECK (amount > 0);

ALTER TABLE "rental_contracts"
  -- A voided agreement keeps its acknowledgment, if it had one, for the record.
  ADD CONSTRAINT rental_contracts_acknowledged_check CHECK (
    (status <> 'ACKNOWLEDGED' OR acknowledged_at IS NOT NULL)
    AND (acknowledged_at IS NULL) = (acknowledgment IS NULL)
    AND (status <> 'ISSUED' OR acknowledged_at IS NULL));

-- At most one agreement in force (issued or acknowledged) per booking.
CREATE UNIQUE INDEX rental_contracts_one_current
  ON "rental_contracts" (tenant_id, booking_id) WHERE status <> 'VOID';

ALTER TABLE "damage_reports"
  ADD CONSTRAINT damage_reports_cost_check CHECK (estimated_cost IS NULL OR estimated_cost >= 0);

-- --- Row-level security ----------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'documents', 'document_downloads', 'document_templates', 'customer_documents',
    'rental_transactions', 'rental_items', 'rental_extensions', 'rental_charges',
    'rental_contracts', 'inspections', 'inspection_items', 'inspection_photos',
    'damage_reports'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (tenant_id = app_current_tenant_id())
         WITH CHECK (tenant_id = app_current_tenant_id())', t);
  END LOOP;
END $$;
