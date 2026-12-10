-- CreateEnum
CREATE TYPE "MaintenancePriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "MaintenanceRequestStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "MaintenanceSource" AS ENUM ('MANUAL', 'DAMAGE_REPORT', 'SCHEDULE');

-- CreateEnum
CREATE TYPE "WorkOrderType" AS ENUM ('REPAIR', 'PREVENTIVE', 'INSPECTION', 'CLEANING');

-- CreateEnum
CREATE TYPE "WorkOrderStatus" AS ENUM ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "WorkOrderOutcome" AS ENUM ('RETURNED_TO_SERVICE', 'STILL_OUT_OF_SERVICE', 'RETIRED');

-- CreateEnum
CREATE TYPE "MaintenanceCostType" AS ENUM ('LABOR', 'PARTS', 'EXTERNAL', 'OTHER');

-- CreateEnum
CREATE TYPE "MaintenancePhotoStage" AS ENUM ('BEFORE', 'AFTER');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('EMAIL', 'SMS', 'IN_APP');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "NotificationAudience" AS ENUM ('STAFF', 'CUSTOMER');

-- AlterTable
ALTER TABLE "business_settings" ADD COLUMN     "reminder_hours_before" INTEGER NOT NULL DEFAULT 24;

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "notify_email" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notify_sms" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "documents" ADD COLUMN     "work_order_id" UUID;

-- CreateTable
CREATE TABLE "maintenance_requests" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "branch_id" UUID NOT NULL,
    "asset_id" UUID,
    "resource_id" UUID,
    "source" "MaintenanceSource" NOT NULL DEFAULT 'MANUAL',
    "damage_report_id" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "priority" "MaintenancePriority" NOT NULL DEFAULT 'NORMAL',
    "status" "MaintenanceRequestStatus" NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT NOT NULL DEFAULT '',
    "reported_by_id" UUID,
    "closed_by_id" UUID,
    "closed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "maintenance_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_work_orders" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "branch_id" UUID NOT NULL,
    "asset_id" UUID,
    "resource_id" UUID,
    "request_id" UUID,
    "schedule_id" UUID,
    "type" "WorkOrderType" NOT NULL DEFAULT 'REPAIR',
    "status" "WorkOrderStatus" NOT NULL DEFAULT 'SCHEDULED',
    "priority" "MaintenancePriority" NOT NULL DEFAULT 'NORMAL',
    "title" TEXT NOT NULL,
    "instructions" TEXT NOT NULL DEFAULT '',
    "out_of_service" BOOLEAN NOT NULL DEFAULT true,
    "assigned_to_id" UUID,
    "planned_start" TIMESTAMPTZ(6) NOT NULL,
    "planned_end" TIMESTAMPTZ(6) NOT NULL,
    "block_id" UUID,
    "started_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "outcome" "WorkOrderOutcome",
    "status_before" TEXT,
    "condition_after" "AssetCondition",
    "work_done" TEXT NOT NULL DEFAULT '',
    "cancel_reason" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "completed_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "maintenance_work_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_costs" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "work_order_id" UUID NOT NULL,
    "type" "MaintenanceCostType" NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "maintenance_costs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_photos" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "work_order_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "stage" "MaintenancePhotoStage" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "maintenance_photos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_schedules" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "asset_id" UUID,
    "resource_id" UUID,
    "title" TEXT NOT NULL,
    "instructions" TEXT NOT NULL DEFAULT '',
    "type" "WorkOrderType" NOT NULL DEFAULT 'PREVENTIVE',
    "interval_days" INTEGER NOT NULL,
    "duration_minutes" INTEGER NOT NULL DEFAULT 120,
    "out_of_service" BOOLEAN NOT NULL DEFAULT true,
    "lead_days" INTEGER NOT NULL DEFAULT 7,
    "next_due_on" DATE NOT NULL,
    "last_done_on" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "maintenance_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID,
    "event" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "audience" "NotificationAudience" NOT NULL,
    "user_id" UUID,
    "customer_id" UUID,
    "recipient" TEXT NOT NULL DEFAULT '',
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "link" TEXT NOT NULL DEFAULT '',
    "entity_type" TEXT NOT NULL DEFAULT '',
    "entity_id" UUID,
    "dedupe_key" TEXT NOT NULL,
    "status" "NotificationStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT NOT NULL DEFAULT '',
    "sent_at" TIMESTAMPTZ(6),
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_logs" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID,
    "notification_id" UUID NOT NULL,
    "attempt" INTEGER NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_templates" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "event" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notification_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "tenant_id" UUID NOT NULL,
    "user_id" UUID,
    "event" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "maintenance_requests_tenant_id_status_created_at_idx" ON "maintenance_requests"("tenant_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "maintenance_requests_tenant_id_branch_id_status_idx" ON "maintenance_requests"("tenant_id", "branch_id", "status");

-- CreateIndex
CREATE INDEX "maintenance_requests_tenant_id_asset_id_idx" ON "maintenance_requests"("tenant_id", "asset_id");

-- CreateIndex
CREATE INDEX "maintenance_requests_tenant_id_resource_id_idx" ON "maintenance_requests"("tenant_id", "resource_id");

-- CreateIndex
CREATE INDEX "maintenance_requests_tenant_id_damage_report_id_idx" ON "maintenance_requests"("tenant_id", "damage_report_id");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_requests_tenant_id_id_key" ON "maintenance_requests"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_requests_tenant_id_number_key" ON "maintenance_requests"("tenant_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_work_orders_block_id_key" ON "maintenance_work_orders"("block_id");

-- CreateIndex
CREATE INDEX "maintenance_work_orders_tenant_id_status_planned_start_idx" ON "maintenance_work_orders"("tenant_id", "status", "planned_start");

-- CreateIndex
CREATE INDEX "maintenance_work_orders_tenant_id_branch_id_status_idx" ON "maintenance_work_orders"("tenant_id", "branch_id", "status");

-- CreateIndex
CREATE INDEX "maintenance_work_orders_tenant_id_asset_id_created_at_idx" ON "maintenance_work_orders"("tenant_id", "asset_id", "created_at");

-- CreateIndex
CREATE INDEX "maintenance_work_orders_tenant_id_resource_id_created_at_idx" ON "maintenance_work_orders"("tenant_id", "resource_id", "created_at");

-- CreateIndex
CREATE INDEX "maintenance_work_orders_tenant_id_assigned_to_id_status_idx" ON "maintenance_work_orders"("tenant_id", "assigned_to_id", "status");

-- CreateIndex
CREATE INDEX "maintenance_work_orders_tenant_id_request_id_idx" ON "maintenance_work_orders"("tenant_id", "request_id");

-- CreateIndex
CREATE INDEX "maintenance_work_orders_tenant_id_schedule_id_idx" ON "maintenance_work_orders"("tenant_id", "schedule_id");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_work_orders_tenant_id_id_key" ON "maintenance_work_orders"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_work_orders_tenant_id_number_key" ON "maintenance_work_orders"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "maintenance_costs_tenant_id_work_order_id_idx" ON "maintenance_costs"("tenant_id", "work_order_id");

-- CreateIndex
CREATE INDEX "maintenance_photos_tenant_id_work_order_id_idx" ON "maintenance_photos"("tenant_id", "work_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_photos_tenant_id_document_id_key" ON "maintenance_photos"("tenant_id", "document_id");

-- CreateIndex
CREATE INDEX "maintenance_schedules_tenant_id_active_next_due_on_idx" ON "maintenance_schedules"("tenant_id", "active", "next_due_on");

-- CreateIndex
CREATE INDEX "maintenance_schedules_tenant_id_asset_id_idx" ON "maintenance_schedules"("tenant_id", "asset_id");

-- CreateIndex
CREATE INDEX "maintenance_schedules_tenant_id_resource_id_idx" ON "maintenance_schedules"("tenant_id", "resource_id");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_schedules_tenant_id_id_key" ON "maintenance_schedules"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "notifications_status_next_attempt_at_idx" ON "notifications"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "notifications_tenant_id_created_at_idx" ON "notifications"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "notifications_tenant_id_user_id_channel_read_at_idx" ON "notifications"("tenant_id", "user_id", "channel", "read_at");

-- CreateIndex
CREATE INDEX "notifications_tenant_id_customer_id_channel_created_at_idx" ON "notifications"("tenant_id", "customer_id", "channel", "created_at");

-- CreateIndex
CREATE INDEX "notifications_tenant_id_entity_type_entity_id_idx" ON "notifications"("tenant_id", "entity_type", "entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_dedupe_key_key" ON "notifications"("dedupe_key");

-- CreateIndex
CREATE INDEX "notification_logs_notification_id_attempt_idx" ON "notification_logs"("notification_id", "attempt");

-- CreateIndex
CREATE INDEX "notification_logs_tenant_id_created_at_idx" ON "notification_logs"("tenant_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "notification_templates_tenant_id_event_channel_key" ON "notification_templates"("tenant_id", "event", "channel");

-- CreateIndex
CREATE INDEX "notification_preferences_tenant_id_user_id_idx" ON "notification_preferences"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "damage_reports_tenant_id_id_key" ON "damage_reports"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_tenant_id_work_order_id_fkey" FOREIGN KEY ("tenant_id", "work_order_id") REFERENCES "maintenance_work_orders"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_requests" ADD CONSTRAINT "maintenance_requests_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_requests" ADD CONSTRAINT "maintenance_requests_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_requests" ADD CONSTRAINT "maintenance_requests_tenant_id_asset_id_fkey" FOREIGN KEY ("tenant_id", "asset_id") REFERENCES "assets"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_requests" ADD CONSTRAINT "maintenance_requests_tenant_id_resource_id_fkey" FOREIGN KEY ("tenant_id", "resource_id") REFERENCES "bookable_resources"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_requests" ADD CONSTRAINT "maintenance_requests_tenant_id_damage_report_id_fkey" FOREIGN KEY ("tenant_id", "damage_report_id") REFERENCES "damage_reports"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_work_orders" ADD CONSTRAINT "maintenance_work_orders_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_work_orders" ADD CONSTRAINT "maintenance_work_orders_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_work_orders" ADD CONSTRAINT "maintenance_work_orders_tenant_id_asset_id_fkey" FOREIGN KEY ("tenant_id", "asset_id") REFERENCES "assets"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_work_orders" ADD CONSTRAINT "maintenance_work_orders_tenant_id_resource_id_fkey" FOREIGN KEY ("tenant_id", "resource_id") REFERENCES "bookable_resources"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_work_orders" ADD CONSTRAINT "maintenance_work_orders_tenant_id_request_id_fkey" FOREIGN KEY ("tenant_id", "request_id") REFERENCES "maintenance_requests"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_work_orders" ADD CONSTRAINT "maintenance_work_orders_tenant_id_schedule_id_fkey" FOREIGN KEY ("tenant_id", "schedule_id") REFERENCES "maintenance_schedules"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_costs" ADD CONSTRAINT "maintenance_costs_tenant_id_work_order_id_fkey" FOREIGN KEY ("tenant_id", "work_order_id") REFERENCES "maintenance_work_orders"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_photos" ADD CONSTRAINT "maintenance_photos_tenant_id_work_order_id_fkey" FOREIGN KEY ("tenant_id", "work_order_id") REFERENCES "maintenance_work_orders"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_photos" ADD CONSTRAINT "maintenance_photos_tenant_id_document_id_fkey" FOREIGN KEY ("tenant_id", "document_id") REFERENCES "documents"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_schedules" ADD CONSTRAINT "maintenance_schedules_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_schedules" ADD CONSTRAINT "maintenance_schedules_tenant_id_asset_id_fkey" FOREIGN KEY ("tenant_id", "asset_id") REFERENCES "assets"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_schedules" ADD CONSTRAINT "maintenance_schedules_tenant_id_resource_id_fkey" FOREIGN KEY ("tenant_id", "resource_id") REFERENCES "bookable_resources"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_logs" ADD CONSTRAINT "notification_logs_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_templates" ADD CONSTRAINT "notification_templates_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ===========================================================================
-- Hand-written from here: checks, partial indexes, tenant isolation.
-- ===========================================================================

-- --- Files ---------------------------------------------------------------------
-- A file belongs to exactly one booking, one customer, or one work order.
ALTER TABLE "documents"
  DROP CONSTRAINT documents_owner_check,
  ADD CONSTRAINT documents_owner_check
    CHECK (num_nonnulls(booking_id, customer_id, work_order_id) = 1),
  ADD CONSTRAINT documents_work_order_kind_check
    CHECK ((kind = 'MAINTENANCE_PHOTO') = (work_order_id IS NOT NULL));

-- --- Settings --------------------------------------------------------------------
ALTER TABLE "business_settings"
  ADD CONSTRAINT business_settings_reminder_check
    CHECK (reminder_hours_before BETWEEN 1 AND 168);

-- --- Maintenance -----------------------------------------------------------------
-- Maintenance is always about one asset or one resource.
ALTER TABLE "maintenance_requests"
  ADD CONSTRAINT maintenance_requests_target_check
    CHECK (num_nonnulls(asset_id, resource_id) = 1),
  ADD CONSTRAINT maintenance_requests_title_check CHECK (length(btrim(title)) > 0),
  ADD CONSTRAINT maintenance_requests_source_check
    CHECK ((source = 'DAMAGE_REPORT') = (damage_report_id IS NOT NULL)),
  ADD CONSTRAINT maintenance_requests_closed_check
    CHECK ((status IN ('RESOLVED', 'REJECTED')) = (closed_at IS NOT NULL));

-- One request per damage report, unless the earlier one was rejected.
CREATE UNIQUE INDEX maintenance_requests_one_per_damage
  ON "maintenance_requests" (tenant_id, damage_report_id)
  WHERE damage_report_id IS NOT NULL AND status <> 'REJECTED';

ALTER TABLE "maintenance_work_orders"
  ADD CONSTRAINT maintenance_work_orders_target_check
    CHECK (num_nonnulls(asset_id, resource_id) = 1),
  ADD CONSTRAINT maintenance_work_orders_title_check CHECK (length(btrim(title)) > 0),
  ADD CONSTRAINT maintenance_work_orders_window_check CHECK (planned_end > planned_start),
  ADD CONSTRAINT maintenance_work_orders_started_check
    CHECK (status = 'CANCELLED'
           OR (status IN ('IN_PROGRESS', 'COMPLETED')) = (started_at IS NOT NULL)),
  ADD CONSTRAINT maintenance_work_orders_completed_check
    CHECK ((status = 'COMPLETED') = (completed_at IS NOT NULL)),
  ADD CONSTRAINT maintenance_work_orders_outcome_check
    CHECK ((status = 'COMPLETED') = (outcome IS NOT NULL)),
  -- Only work that takes the unit out of service holds a block.
  ADD CONSTRAINT maintenance_work_orders_block_check
    CHECK (block_id IS NULL OR out_of_service),
  ADD CONSTRAINT maintenance_work_orders_block_fkey
    FOREIGN KEY (block_id) REFERENCES "booking_allocations"(id) ON DELETE SET NULL;

-- One piece of work at a time keeps a unit out of service.
CREATE UNIQUE INDEX maintenance_work_orders_one_active_asset
  ON "maintenance_work_orders" (tenant_id, asset_id)
  WHERE status = 'IN_PROGRESS' AND out_of_service AND asset_id IS NOT NULL;
CREATE UNIQUE INDEX maintenance_work_orders_one_active_resource
  ON "maintenance_work_orders" (tenant_id, resource_id)
  WHERE status = 'IN_PROGRESS' AND out_of_service AND resource_id IS NOT NULL;
-- A schedule has at most one work order waiting or under way.
CREATE UNIQUE INDEX maintenance_work_orders_one_open_per_schedule
  ON "maintenance_work_orders" (tenant_id, schedule_id)
  WHERE schedule_id IS NOT NULL AND status IN ('SCHEDULED', 'IN_PROGRESS');

ALTER TABLE "maintenance_costs"
  ADD CONSTRAINT maintenance_costs_amount_check CHECK (amount > 0),
  ADD CONSTRAINT maintenance_costs_description_check CHECK (length(btrim(description)) > 0);

ALTER TABLE "maintenance_schedules"
  ADD CONSTRAINT maintenance_schedules_target_check
    CHECK (num_nonnulls(asset_id, resource_id) = 1),
  ADD CONSTRAINT maintenance_schedules_title_check CHECK (length(btrim(title)) > 0),
  ADD CONSTRAINT maintenance_schedules_interval_check CHECK (interval_days BETWEEN 1 AND 3650),
  ADD CONSTRAINT maintenance_schedules_duration_check
    CHECK (duration_minutes BETWEEN 15 AND 43200),
  ADD CONSTRAINT maintenance_schedules_lead_check CHECK (lead_days BETWEEN 0 AND 90);

-- --- Notifications ---------------------------------------------------------------
ALTER TABLE "notifications"
  ADD CONSTRAINT notifications_subject_check CHECK (length(btrim(subject)) > 0),
  ADD CONSTRAINT notifications_attempts_check CHECK (attempts >= 0),
  -- Staff messages go to a user; customer messages are about a customer.
  ADD CONSTRAINT notifications_audience_check
    CHECK ((audience = 'STAFF' AND user_id IS NOT NULL)
           OR (audience = 'CUSTOMER' AND customer_id IS NOT NULL)),
  -- An email or text message needs somewhere to go; an in-app one needs a reader.
  ADD CONSTRAINT notifications_recipient_check
    CHECK ((channel = 'IN_APP' AND user_id IS NOT NULL)
           OR (channel <> 'IN_APP' AND length(recipient) > 0)),
  ADD CONSTRAINT notifications_sent_check CHECK ((status = 'SENT') = (sent_at IS NOT NULL)),
  ADD CONSTRAINT notifications_user_fkey
    FOREIGN KEY (user_id) REFERENCES "users"(id) ON DELETE CASCADE,
  ADD CONSTRAINT notifications_customer_fkey
    FOREIGN KEY (tenant_id, customer_id) REFERENCES "customers"(tenant_id, id) ON DELETE CASCADE;

ALTER TABLE "notification_templates"
  ADD CONSTRAINT notification_templates_subject_check CHECK (length(btrim(subject)) > 0),
  ADD CONSTRAINT notification_templates_body_check CHECK (length(btrim(body)) > 0);

-- One switch per event and channel for the business, and one per staff member.
CREATE UNIQUE INDEX notification_preferences_business
  ON "notification_preferences" (tenant_id, event, channel) WHERE user_id IS NULL;
CREATE UNIQUE INDEX notification_preferences_user
  ON "notification_preferences" (tenant_id, user_id, event, channel) WHERE user_id IS NOT NULL;
ALTER TABLE "notification_preferences"
  ADD CONSTRAINT notification_preferences_user_fkey
    FOREIGN KEY (user_id) REFERENCES "users"(id) ON DELETE CASCADE;

-- Delivery attempts are history: nobody edits them.
REVOKE UPDATE ON "notification_logs" FROM rentflow_app, rentflow_platform;

-- ---------------------------------------------------------------------------
-- Tenant isolation. Platform messages (no tenant) are invisible to every
-- business: only the worker, on the platform connection, reads them.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'maintenance_requests', 'maintenance_work_orders', 'maintenance_costs',
    'maintenance_photos', 'maintenance_schedules',
    'notifications', 'notification_logs', 'notification_templates', 'notification_preferences'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (tenant_id = app_current_tenant_id())
         WITH CHECK (tenant_id = app_current_tenant_id())', t);
  END LOOP;
END $$;
