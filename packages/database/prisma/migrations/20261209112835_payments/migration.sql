-- CreateEnum
CREATE TYPE "HandoverPayment" AS ENUM ('NONE', 'DEPOSIT', 'FULL');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'BANK_TRANSFER', 'E_WALLET', 'CARD_TERMINAL', 'ONLINE');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "PaymentTarget" AS ENUM ('BOOKING', 'DEPOSIT', 'CHARGE');

-- CreateEnum
CREATE TYPE "DepositMovementType" AS ENUM ('COLLECTED', 'DEDUCTED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "LedgerAccountType" AS ENUM ('ASSET', 'LIABILITY', 'REVENUE', 'EXPENSE');

-- AlterEnum
ALTER TYPE "DocumentKind" ADD VALUE 'RECEIPT';

-- AlterTable
ALTER TABLE "business_settings" ADD COLUMN     "handover_payment" "HandoverPayment" NOT NULL DEFAULT 'FULL';

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'manual',
    "provider_ref" TEXT,
    "checkout_url" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" "PaymentStatus" NOT NULL,
    "reference" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "failure_reason" TEXT NOT NULL DEFAULT '',
    "received_at" TIMESTAMPTZ(6),
    "recorded_by_id" UUID,
    "verified_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_allocations" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "target_type" "PaymentTarget" NOT NULL,
    "charge_id" UUID,
    "amount" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deposit_movements" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "type" "DepositMovementType" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "payment_id" UUID,
    "charge_id" UUID,
    "refund_id" UUID,
    "reason" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deposit_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "payment_id" UUID,
    "target_type" "PaymentTarget" NOT NULL,
    "charge_id" UUID,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'manual',
    "provider_ref" TEXT,
    "status" "RefundStatus" NOT NULL,
    "reason" TEXT NOT NULL,
    "reference" TEXT NOT NULL DEFAULT '',
    "failure_reason" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "processed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_accounts" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "LedgerAccountType" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financial_ledger" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "debit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL,
    "source_type" TEXT NOT NULL,
    "source_id" UUID NOT NULL,
    "booking_id" UUID,
    "branch_id" UUID,
    "description" TEXT NOT NULL,
    "posted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "financial_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipts" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "document_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_counters" (
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "tenant_counters_pkey" PRIMARY KEY ("tenant_id","name")
);

-- CreateTable
CREATE TABLE "idempotency_keys" (
    "tenant_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "response" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("tenant_id","key")
);

-- CreateTable
CREATE TABLE "webhook_events" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "provider" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "tenant_id" UUID,
    "payload" JSONB NOT NULL,
    "outcome" TEXT NOT NULL DEFAULT 'RECEIVED',
    "detail" TEXT NOT NULL DEFAULT '',
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(6),

    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payments_tenant_id_booking_id_idx" ON "payments"("tenant_id", "booking_id");

-- CreateIndex
CREATE INDEX "payments_tenant_id_status_created_at_idx" ON "payments"("tenant_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "payments_tenant_id_branch_id_received_at_idx" ON "payments"("tenant_id", "branch_id", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "payments_tenant_id_id_key" ON "payments"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_provider_provider_ref_key" ON "payments"("provider", "provider_ref");

-- CreateIndex
CREATE INDEX "payment_allocations_tenant_id_payment_id_idx" ON "payment_allocations"("tenant_id", "payment_id");

-- CreateIndex
CREATE INDEX "payment_allocations_tenant_id_charge_id_idx" ON "payment_allocations"("tenant_id", "charge_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_allocations_tenant_id_id_key" ON "payment_allocations"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "deposit_movements_tenant_id_booking_id_idx" ON "deposit_movements"("tenant_id", "booking_id");

-- CreateIndex
CREATE INDEX "deposit_movements_tenant_id_type_created_at_idx" ON "deposit_movements"("tenant_id", "type", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "deposit_movements_tenant_id_id_key" ON "deposit_movements"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "refunds_tenant_id_booking_id_idx" ON "refunds"("tenant_id", "booking_id");

-- CreateIndex
CREATE INDEX "refunds_tenant_id_payment_id_idx" ON "refunds"("tenant_id", "payment_id");

-- CreateIndex
CREATE INDEX "refunds_tenant_id_status_created_at_idx" ON "refunds"("tenant_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_tenant_id_id_key" ON "refunds"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_provider_provider_ref_key" ON "refunds"("provider", "provider_ref");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_accounts_tenant_id_id_key" ON "ledger_accounts"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_accounts_tenant_id_code_key" ON "ledger_accounts"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "financial_ledger_tenant_id_entry_id_idx" ON "financial_ledger"("tenant_id", "entry_id");

-- CreateIndex
CREATE INDEX "financial_ledger_tenant_id_account_id_posted_at_idx" ON "financial_ledger"("tenant_id", "account_id", "posted_at");

-- CreateIndex
CREATE INDEX "financial_ledger_tenant_id_posted_at_idx" ON "financial_ledger"("tenant_id", "posted_at");

-- CreateIndex
CREATE INDEX "financial_ledger_tenant_id_source_type_source_id_idx" ON "financial_ledger"("tenant_id", "source_type", "source_id");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_tenant_id_payment_id_key" ON "receipts"("tenant_id", "payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_tenant_id_number_key" ON "receipts"("tenant_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_tenant_id_document_id_key" ON "receipts"("tenant_id", "document_id");

-- CreateIndex
CREATE INDEX "idempotency_keys_expires_at_idx" ON "idempotency_keys"("expires_at");

-- CreateIndex
CREATE INDEX "webhook_events_received_at_idx" ON "webhook_events"("received_at");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_events_provider_event_id_key" ON "webhook_events"("provider", "event_id");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenant_id_booking_id_fkey" FOREIGN KEY ("tenant_id", "booking_id") REFERENCES "bookings"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_tenant_id_payment_id_fkey" FOREIGN KEY ("tenant_id", "payment_id") REFERENCES "payments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_tenant_id_charge_id_fkey" FOREIGN KEY ("tenant_id", "charge_id") REFERENCES "rental_charges"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deposit_movements" ADD CONSTRAINT "deposit_movements_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deposit_movements" ADD CONSTRAINT "deposit_movements_tenant_id_booking_id_fkey" FOREIGN KEY ("tenant_id", "booking_id") REFERENCES "bookings"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deposit_movements" ADD CONSTRAINT "deposit_movements_tenant_id_charge_id_fkey" FOREIGN KEY ("tenant_id", "charge_id") REFERENCES "rental_charges"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deposit_movements" ADD CONSTRAINT "deposit_movements_tenant_id_payment_id_fkey" FOREIGN KEY ("tenant_id", "payment_id") REFERENCES "payments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deposit_movements" ADD CONSTRAINT "deposit_movements_tenant_id_refund_id_fkey" FOREIGN KEY ("tenant_id", "refund_id") REFERENCES "refunds"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_tenant_id_booking_id_fkey" FOREIGN KEY ("tenant_id", "booking_id") REFERENCES "bookings"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_tenant_id_payment_id_fkey" FOREIGN KEY ("tenant_id", "payment_id") REFERENCES "payments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_tenant_id_charge_id_fkey" FOREIGN KEY ("tenant_id", "charge_id") REFERENCES "rental_charges"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_ledger" ADD CONSTRAINT "financial_ledger_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_ledger" ADD CONSTRAINT "financial_ledger_tenant_id_account_id_fkey" FOREIGN KEY ("tenant_id", "account_id") REFERENCES "ledger_accounts"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_tenant_id_payment_id_fkey" FOREIGN KEY ("tenant_id", "payment_id") REFERENCES "payments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_tenant_id_document_id_fkey" FOREIGN KEY ("tenant_id", "document_id") REFERENCES "documents"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_counters" ADD CONSTRAINT "tenant_counters_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ===========================================================================
-- Hand-written from here: rules Prisma cannot express.
-- ===========================================================================

ALTER TABLE "payments"
  ADD CONSTRAINT payments_amount_check CHECK (amount > 0),
  ADD CONSTRAINT payments_received_check CHECK (status <> 'SUCCEEDED' OR received_at IS NOT NULL),
  -- Staff-recorded money is "manual"; only online payments go through a gateway.
  ADD CONSTRAINT payments_provider_check CHECK ((method = 'ONLINE') = (provider <> 'manual'));

ALTER TABLE "payment_allocations"
  ADD CONSTRAINT payment_allocations_amount_check CHECK (amount > 0),
  ADD CONSTRAINT payment_allocations_target_check CHECK ((target_type = 'CHARGE') = (charge_id IS NOT NULL));
-- A payment names each thing it pays once.
CREATE UNIQUE INDEX payment_allocations_once
  ON "payment_allocations" (tenant_id, payment_id, target_type, charge_id) NULLS NOT DISTINCT;

ALTER TABLE "deposit_movements"
  ADD CONSTRAINT deposit_movements_amount_check CHECK (amount > 0),
  ADD CONSTRAINT deposit_movements_links_check CHECK (
    (type = 'COLLECTED') = (payment_id IS NOT NULL)
    AND (type = 'REFUNDED') = (refund_id IS NOT NULL)
    AND (charge_id IS NULL OR type = 'DEDUCTED'));
-- A payment's deposit part, and a refund, are each recorded once.
CREATE UNIQUE INDEX deposit_movements_payment_once
  ON "deposit_movements" (tenant_id, payment_id) WHERE payment_id IS NOT NULL;
CREATE UNIQUE INDEX deposit_movements_refund_once
  ON "deposit_movements" (tenant_id, refund_id) WHERE refund_id IS NOT NULL;

ALTER TABLE "refunds"
  ADD CONSTRAINT refunds_amount_check CHECK (amount > 0),
  ADD CONSTRAINT refunds_target_check CHECK ((target_type = 'CHARGE') = (charge_id IS NOT NULL)),
  ADD CONSTRAINT refunds_payment_check CHECK (target_type = 'DEPOSIT' OR payment_id IS NOT NULL),
  ADD CONSTRAINT refunds_online_check CHECK (
    (method = 'ONLINE') = (provider <> 'manual') AND (method <> 'ONLINE' OR payment_id IS NOT NULL)),
  ADD CONSTRAINT refunds_processed_check CHECK (status = 'PENDING' OR processed_at IS NOT NULL);

ALTER TABLE "financial_ledger"
  ADD CONSTRAINT financial_ledger_side_check CHECK (
    debit >= 0 AND credit >= 0 AND (debit > 0) <> (credit > 0));

ALTER TABLE "tenant_counters"
  ADD CONSTRAINT tenant_counters_value_check CHECK (value >= 0);

-- ---------------------------------------------------------------------------
-- The ledger and the deposit history are append-only.
-- ---------------------------------------------------------------------------
REVOKE UPDATE, DELETE ON "financial_ledger", "deposit_movements" FROM rentflow_app, rentflow_platform;

CREATE TRIGGER financial_ledger_append_only BEFORE UPDATE OR DELETE ON "financial_ledger"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER deposit_movements_append_only BEFORE UPDATE OR DELETE ON "deposit_movements"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Every entry balances. Checked when the transaction commits, so the lines of
-- one entry can be inserted one after another.
CREATE FUNCTION ledger_entry_balanced() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
DECLARE
  debits numeric;
  credits numeric;
  currencies integer;
BEGIN
  SELECT sum(debit), sum(credit), count(DISTINCT currency)
    INTO debits, credits, currencies
    FROM financial_ledger
   WHERE tenant_id = NEW.tenant_id AND entry_id = NEW.entry_id;
  IF debits <> credits OR currencies <> 1 THEN
    RAISE EXCEPTION 'ledger entry % does not balance: debits %, credits %', NEW.entry_id, debits, credits
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER financial_ledger_balanced
  AFTER INSERT ON "financial_ledger"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION ledger_entry_balanced();

-- Money already received cannot be edited away: a payment that has succeeded
-- keeps its amount, booking and method for good, and cannot be deleted.
CREATE FUNCTION payments_guard() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payments are never deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.amount <> OLD.amount OR NEW.currency <> OLD.currency OR NEW.booking_id <> OLD.booking_id
     OR NEW.method <> OLD.method OR NEW.tenant_id <> OLD.tenant_id THEN
    RAISE EXCEPTION 'a payment''s amount, currency, booking and method cannot change'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status <> 'PENDING' AND NEW.status <> OLD.status THEN
    RAISE EXCEPTION 'a payment that has % cannot change status', lower(OLD.status::text)
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER payments_guard BEFORE UPDATE OR DELETE ON "payments"
  FOR EACH ROW EXECUTE FUNCTION payments_guard();
CREATE TRIGGER payment_allocations_append_only BEFORE UPDATE OR DELETE ON "payment_allocations"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE FUNCTION refunds_guard() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'refunds are never deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.amount <> OLD.amount OR NEW.booking_id <> OLD.booking_id
     OR NEW.payment_id IS DISTINCT FROM OLD.payment_id OR NEW.target_type <> OLD.target_type
     OR NEW.charge_id IS DISTINCT FROM OLD.charge_id OR NEW.tenant_id <> OLD.tenant_id THEN
    RAISE EXCEPTION 'a refund''s amount and target cannot change' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status <> 'PENDING' AND NEW.status <> OLD.status THEN
    RAISE EXCEPTION 'a refund that has % cannot change status', lower(OLD.status::text)
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER refunds_guard BEFORE UPDATE OR DELETE ON "refunds"
  FOR EACH ROW EXECUTE FUNCTION refunds_guard();

-- ---------------------------------------------------------------------------
-- Tenant isolation.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'payments', 'payment_allocations', 'deposit_movements', 'refunds', 'ledger_accounts',
    'financial_ledger', 'receipts', 'tenant_counters', 'idempotency_keys'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (tenant_id = app_current_tenant_id())
         WITH CHECK (tenant_id = app_current_tenant_id())', t);
  END LOOP;
END $$;

-- Gateway notifications arrive before their tenant is known, so they are
-- handled with the platform connection only.
REVOKE ALL ON "webhook_events" FROM rentflow_app;
