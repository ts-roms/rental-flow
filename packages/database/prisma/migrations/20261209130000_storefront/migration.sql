-- CreateEnum
CREATE TYPE "StoreImageKind" AS ENUM ('LOGO', 'BANNER', 'PRODUCT');

-- CreateEnum
CREATE TYPE "CustomerRequestType" AS ENUM ('CANCELLATION', 'RESCHEDULE', 'EXTENSION', 'SUPPORT');

-- CreateEnum
CREATE TYPE "CustomerRequestStatus" AS ENUM ('OPEN', 'RESOLVED', 'DECLINED', 'WITHDRAWN');

-- AlterTable
ALTER TABLE "business_settings" ADD COLUMN     "online_booking_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "online_hold_minutes" INTEGER NOT NULL DEFAULT 1440,
ADD COLUMN     "payment_instructions" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "storefront_about" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "storefront_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "storefront_tagline" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "store_images" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "kind" "StoreImageKind" NOT NULL,
    "product_id" UUID,
    "status" "DocumentStatus" NOT NULL DEFAULT 'PENDING',
    "storage_key" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "alt_text" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "uploaded_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ready_at" TIMESTAMPTZ(6),

    CONSTRAINT "store_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_domains" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "domain" CITEXT NOT NULL,
    "verification_token" TEXT NOT NULL,
    "verified_at" TIMESTAMPTZ(6),
    "last_checked_at" TIMESTAMPTZ(6),
    "last_check_error" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenant_domains_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_addresses" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "address_line" TEXT NOT NULL,
    "city" TEXT NOT NULL DEFAULT '',
    "province" TEXT NOT NULL DEFAULT '',
    "postal_code" TEXT NOT NULL DEFAULT '',
    "country" CHAR(2) NOT NULL DEFAULT 'PH',
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "customer_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_requests" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "booking_id" UUID,
    "type" "CustomerRequestType" NOT NULL,
    "status" "CustomerRequestStatus" NOT NULL DEFAULT 'OPEN',
    "message" TEXT NOT NULL,
    "requested_starts_at" TIMESTAMPTZ(6),
    "requested_ends_at" TIMESTAMPTZ(6),
    "response" TEXT NOT NULL DEFAULT '',
    "handled_by_id" UUID,
    "handled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "customer_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "store_images_storage_key_key" ON "store_images"("storage_key");

-- CreateIndex
CREATE INDEX "store_images_tenant_id_kind_product_id_sort_order_idx" ON "store_images"("tenant_id", "kind", "product_id", "sort_order");

-- CreateIndex
CREATE INDEX "store_images_status_created_at_idx" ON "store_images"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "store_images_tenant_id_id_key" ON "store_images"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_domains_domain_key" ON "tenant_domains"("domain");

-- CreateIndex
CREATE INDEX "tenant_domains_tenant_id_idx" ON "tenant_domains"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_domains_tenant_id_id_key" ON "tenant_domains"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "customer_addresses_tenant_id_customer_id_idx" ON "customer_addresses"("tenant_id", "customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_addresses_tenant_id_id_key" ON "customer_addresses"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "customer_requests_tenant_id_status_created_at_idx" ON "customer_requests"("tenant_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "customer_requests_tenant_id_customer_id_created_at_idx" ON "customer_requests"("tenant_id", "customer_id", "created_at");

-- CreateIndex
CREATE INDEX "customer_requests_tenant_id_booking_id_idx" ON "customer_requests"("tenant_id", "booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_requests_tenant_id_id_key" ON "customer_requests"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "customers_tenant_id_user_id_key" ON "customers"("tenant_id", "user_id");

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_images" ADD CONSTRAINT "store_images_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_images" ADD CONSTRAINT "store_images_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "rental_products"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_domains" ADD CONSTRAINT "tenant_domains_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_requests" ADD CONSTRAINT "customer_requests_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_requests" ADD CONSTRAINT "customer_requests_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_requests" ADD CONSTRAINT "customer_requests_tenant_id_booking_id_fkey" FOREIGN KEY ("tenant_id", "booking_id") REFERENCES "bookings"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written from here: rules Prisma cannot express.
-- ---------------------------------------------------------------------------

ALTER TABLE "business_settings"
  ADD CONSTRAINT business_settings_online_hold_check
    CHECK (online_hold_minutes BETWEEN 15 AND 10080);

-- A product picture belongs to a product; a logo or banner to the business.
ALTER TABLE "store_images"
  ADD CONSTRAINT store_images_owner_check
    CHECK ((kind = 'PRODUCT') = (product_id IS NOT NULL)),
  ADD CONSTRAINT store_images_size_check CHECK (size_bytes > 0),
  ADD CONSTRAINT store_images_type_check
    CHECK (mime_type IN ('image/png', 'image/jpeg', 'image/webp'));

ALTER TABLE "tenant_domains"
  ADD CONSTRAINT tenant_domains_domain_check
    CHECK (domain::text ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'
           AND length(domain::text) <= 253);

ALTER TABLE "customer_addresses"
  ADD CONSTRAINT customer_addresses_line_check CHECK (length(btrim(address_line)) > 0);

-- One default address per customer.
CREATE UNIQUE INDEX customer_addresses_one_default
  ON "customer_addresses" (tenant_id, customer_id) WHERE is_default;

ALTER TABLE "customer_requests"
  ADD CONSTRAINT customer_requests_message_check CHECK (length(btrim(message)) > 0),
  -- Everything except a general question is about a booking.
  ADD CONSTRAINT customer_requests_booking_check
    CHECK (type = 'SUPPORT' OR booking_id IS NOT NULL),
  ADD CONSTRAINT customer_requests_period_check
    CHECK (requested_starts_at IS NULL OR requested_ends_at IS NULL
           OR requested_ends_at > requested_starts_at),
  ADD CONSTRAINT customer_requests_handled_check
    CHECK ((status IN ('RESOLVED', 'DECLINED')) = (handled_at IS NOT NULL));

-- A customer cannot pile up the same open request on one booking.
CREATE UNIQUE INDEX customer_requests_one_open
  ON "customer_requests" (tenant_id, booking_id, type)
  WHERE status = 'OPEN' AND booking_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Tenant isolation.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'store_images', 'tenant_domains', 'customer_addresses', 'customer_requests'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (tenant_id = app_current_tenant_id())
         WITH CHECK (tenant_id = app_current_tenant_id())', t);
  END LOOP;
END $$;
