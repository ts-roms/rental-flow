-- CreateEnum
CREATE TYPE "BillingInterval" AS ENUM ('MONTHLY', 'ANNUAL');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('OPEN', 'PAID', 'VOID');

-- CreateEnum
CREATE TYPE "SubscriptionPaymentMethod" AS ENUM ('CASH', 'BANK_TRANSFER', 'GATEWAY', 'OTHER');

-- CreateEnum
CREATE TYPE "BranchStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "approved_at" TIMESTAMPTZ(6),
ADD COLUMN     "archived_at" TIMESTAMPTZ(6),
ADD COLUMN     "suspended_at" TIMESTAMPTZ(6),
ADD COLUMN     "suspension_reason" TEXT;

-- CreateTable
CREATE TABLE "subscription_plans" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "currency" CHAR(3) NOT NULL DEFAULT 'PHP',
    "monthly_price" DECIMAL(12,2),
    "annual_price" DECIMAL(12,2),
    "trial_days" INTEGER NOT NULL DEFAULT 0,
    "max_users" INTEGER,
    "max_branches" INTEGER,
    "max_storage_mb" INTEGER,
    "max_bookings_per_month" INTEGER,
    "features" JSONB NOT NULL DEFAULT '[]',
    "is_public" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "subscription_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "status" "SubscriptionStatus" NOT NULL,
    "interval" "BillingInterval" NOT NULL DEFAULT 'MONTHLY',
    "current_period_start" TIMESTAMPTZ(6) NOT NULL,
    "current_period_end" TIMESTAMPTZ(6) NOT NULL,
    "trial_ends_at" TIMESTAMPTZ(6),
    "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
    "cancelled_at" TIMESTAMPTZ(6),
    "pending_plan_id" UUID,
    "pending_interval" "BillingInterval",
    "extra_users" INTEGER NOT NULL DEFAULT 0,
    "extra_branches" INTEGER NOT NULL DEFAULT 0,
    "extra_storage_mb" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "subscription_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'OPEN',
    "currency" CHAR(3) NOT NULL,
    "period_start" TIMESTAMPTZ(6) NOT NULL,
    "period_end" TIMESTAMPTZ(6) NOT NULL,
    "subtotal" DECIMAL(12,2) NOT NULL,
    "tax_rate" DECIMAL(5,2) NOT NULL,
    "tax" DECIMAL(12,2) NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "issued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "due_at" TIMESTAMPTZ(6) NOT NULL,
    "paid_at" TIMESTAMPTZ(6),
    "voided_at" TIMESTAMPTZ(6),
    "void_reason" TEXT,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_lines" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unit_amount" DECIMAL(12,2) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_payments" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "method" "SubscriptionPaymentMethod" NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL,
    "recorded_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branches" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "BranchStatus" NOT NULL DEFAULT 'ACTIVE',
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "phone" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "address_line" TEXT NOT NULL DEFAULT '',
    "city" TEXT NOT NULL DEFAULT '',
    "province" TEXT NOT NULL DEFAULT '',
    "postal_code" TEXT NOT NULL DEFAULT '',
    "timezone" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership_branches" (
    "tenant_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_branches_pkey" PRIMARY KEY ("membership_id","branch_id")
);

-- CreateTable
CREATE TABLE "business_settings" (
    "tenant_id" UUID NOT NULL,
    "legal_name" TEXT NOT NULL DEFAULT '',
    "contact_email" TEXT NOT NULL DEFAULT '',
    "contact_phone" TEXT NOT NULL DEFAULT '',
    "address_line" TEXT NOT NULL DEFAULT '',
    "city" TEXT NOT NULL DEFAULT '',
    "province" TEXT NOT NULL DEFAULT '',
    "postal_code" TEXT NOT NULL DEFAULT '',
    "country" CHAR(2) NOT NULL DEFAULT 'PH',
    "tax_registration_no" TEXT NOT NULL DEFAULT '',
    "tax_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "tax_inclusive" BOOLEAN NOT NULL DEFAULT true,
    "business_hours" JSONB NOT NULL DEFAULT '{}',
    "booking_policy" TEXT NOT NULL DEFAULT '',
    "rental_policy" TEXT NOT NULL DEFAULT '',
    "cancellation_policy" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "business_settings_pkey" PRIMARY KEY ("tenant_id")
);

-- CreateTable
CREATE TABLE "holidays" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID,
    "date" DATE NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subscription_plans_key_key" ON "subscription_plans"("key");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_tenant_id_key" ON "subscriptions"("tenant_id");

-- CreateIndex
CREATE INDEX "subscriptions_status_current_period_end_idx" ON "subscriptions"("status", "current_period_end");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_number_key" ON "invoices"("number");

-- CreateIndex
CREATE INDEX "invoices_tenant_id_issued_at_idx" ON "invoices"("tenant_id", "issued_at" DESC);

-- CreateIndex
CREATE INDEX "invoices_status_due_at_idx" ON "invoices"("status", "due_at");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_tenant_id_id_key" ON "invoices"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "invoice_lines_invoice_id_idx" ON "invoice_lines"("invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_payments_idempotency_key_key" ON "subscription_payments"("idempotency_key");

-- CreateIndex
CREATE INDEX "subscription_payments_invoice_id_idx" ON "subscription_payments"("invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "branches_tenant_id_code_key" ON "branches"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "branches_tenant_id_id_key" ON "branches"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "membership_branches_tenant_id_branch_id_idx" ON "membership_branches"("tenant_id", "branch_id");

-- CreateIndex
CREATE INDEX "holidays_tenant_id_date_idx" ON "holidays"("tenant_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "holidays_tenant_id_id_key" ON "holidays"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_pending_plan_id_fkey" FOREIGN KEY ("pending_plan_id") REFERENCES "subscription_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_tenant_id_invoice_id_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "invoices"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_tenant_id_invoice_id_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_branches" ADD CONSTRAINT "membership_branches_tenant_id_membership_id_fkey" FOREIGN KEY ("tenant_id", "membership_id") REFERENCES "tenant_memberships"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_branches" ADD CONSTRAINT "membership_branches_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_settings" ADD CONSTRAINT "business_settings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ===========================================================================
-- Hand-written from here: constraints, row-level security, and privileges
-- that Prisma cannot express.
-- ===========================================================================

-- --- Constraints -----------------------------------------------------------
ALTER TABLE "subscription_plans"
  ADD CONSTRAINT subscription_plans_key_format CHECK (key ~ '^[A-Z][A-Z0-9_]{1,40}$'),
  ADD CONSTRAINT subscription_plans_currency_format CHECK (currency ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT subscription_plans_prices_non_negative
    CHECK (COALESCE(monthly_price, 0) >= 0 AND COALESCE(annual_price, 0) >= 0),
  ADD CONSTRAINT subscription_plans_limits_positive CHECK (
    COALESCE(max_users, 1) >= 1 AND COALESCE(max_branches, 1) >= 1
    AND COALESCE(max_storage_mb, 0) >= 0 AND COALESCE(max_bookings_per_month, 0) >= 0
    AND trial_days BETWEEN 0 AND 365);

ALTER TABLE "subscriptions"
  ADD CONSTRAINT subscriptions_period_order CHECK (current_period_end > current_period_start),
  ADD CONSTRAINT subscriptions_extras_non_negative
    CHECK (extra_users >= 0 AND extra_branches >= 0 AND extra_storage_mb >= 0);

ALTER TABLE "invoices"
  ADD CONSTRAINT invoices_amounts CHECK (
    subtotal >= 0 AND tax >= 0 AND total = subtotal + tax AND tax_rate BETWEEN 0 AND 100),
  ADD CONSTRAINT invoices_paid_has_date CHECK ((status = 'PAID') = (paid_at IS NOT NULL)),
  ADD CONSTRAINT invoices_void_has_date CHECK ((status = 'VOID') = (voided_at IS NOT NULL));

ALTER TABLE "invoice_lines"
  -- A line may be negative: a credit for unused time when a plan changes.
  ADD CONSTRAINT invoice_lines_amount CHECK (quantity >= 1 AND amount = quantity * unit_amount);

ALTER TABLE "subscription_payments"
  ADD CONSTRAINT subscription_payments_amount_positive CHECK (amount > 0);

ALTER TABLE "branches"
  ADD CONSTRAINT branches_code_format CHECK (code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$');
-- At most one default branch per tenant.
CREATE UNIQUE INDEX branches_one_default_per_tenant ON "branches" (tenant_id) WHERE is_default;

ALTER TABLE "business_settings"
  ADD CONSTRAINT business_settings_tax_rate_range CHECK (tax_rate BETWEEN 0 AND 100);

-- One holiday per date per branch; NULL branch (all branches) counts as a value.
CREATE UNIQUE INDEX "holidays_unique_date" ON "holidays" ("tenant_id", "date", "branch_id") NULLS NOT DISTINCT;

-- Human-readable invoice numbers, gap-tolerant and never reused.
CREATE SEQUENCE invoice_number_seq AS bigint START 1;
GRANT USAGE ON SEQUENCE invoice_number_seq TO rentflow_platform;
-- Default privileges give the tenant role every sequence; this one is not for it.
REVOKE ALL ON SEQUENCE invoice_number_seq FROM rentflow_app;

-- --- Row-level security ----------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'subscriptions', 'invoices', 'invoice_lines', 'subscription_payments',
    'branches', 'membership_branches', 'business_settings', 'holidays'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (tenant_id = app_current_tenant_id())
         WITH CHECK (tenant_id = app_current_tenant_id())', t);
  END LOOP;
END $$;

-- --- Privileges of the tenant runtime role ---------------------------------
-- A tenant reads its plan, subscription, and invoices but can never write
-- them: every billing change goes through the platform connection, where the
-- rules live. Otherwise a bug in tenant code could grant a free upgrade.
REVOKE INSERT, UPDATE, DELETE ON "subscription_plans" FROM rentflow_app;
REVOKE INSERT, UPDATE, DELETE ON "subscriptions", "invoices", "invoice_lines", "subscription_payments"
  FROM rentflow_app;
REVOKE ALL ON "platform_settings" FROM rentflow_app;

-- A tenant may edit its own name, currency, and timezone — not its status.
GRANT UPDATE ("name", "currency", "timezone", "updated_at") ON "tenants" TO rentflow_app;

-- --- Append-only money records ---------------------------------------------
REVOKE UPDATE, DELETE ON "subscription_payments" FROM rentflow_platform;
CREATE TRIGGER subscription_payments_append_only BEFORE UPDATE OR DELETE ON "subscription_payments"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- An issued invoice keeps its amounts; only its status fields may change.
CREATE FUNCTION invoices_protect_amounts() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF (NEW.subtotal, NEW.tax, NEW.tax_rate, NEW.total, NEW.currency, NEW.number, NEW.tenant_id,
      NEW.period_start, NEW.period_end)
     IS DISTINCT FROM
     (OLD.subtotal, OLD.tax, OLD.tax_rate, OLD.total, OLD.currency, OLD.number, OLD.tenant_id,
      OLD.period_start, OLD.period_end) THEN
    RAISE EXCEPTION 'invoice amounts are immutable once issued' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invoices_immutable_amounts BEFORE UPDATE ON "invoices"
  FOR EACH ROW EXECUTE FUNCTION invoices_protect_amounts();
