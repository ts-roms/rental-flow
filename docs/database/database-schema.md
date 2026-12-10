# Database schema

Every table, grouped by domain, with what Prisma cannot express and therefore lives as hand-written SQL in the migrations. Built from `packages/database/prisma/schema.prisma` and `packages/database/prisma/migrations/*/migration.sql` as they are on 2026-12-10 (fourteen migrations, the last being `20261210160000_users_visible_within_tenant`).

The earlier plan is [DATABASE_DESIGN.md](../../DATABASE_DESIGN.md). Where it and the migrations disagree, the migrations are right; the differences are listed [at the end](#differences-from-database_designmd). Diagrams are in the [ERD](erd.md). How to write a migration is in [migrations](migrations.md).

## Counts, and how they were computed

| Fact                                                  | Count | How                                                                                                                             |
| ----------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------- |
| Tables                                                | 87    | `CREATE TABLE` statements across all migrations (no table is dropped); equals the number of `model` blocks in `schema.prisma`   |
| Tables with forced row-level security                 | 77    | Table names in the `ENABLE` / `FORCE ROW LEVEL SECURITY` loops of each migration (76), plus `tenants`, which has its own policy |
| Tables with row-level security enabled but not forced | 1     | `users`, with a `SELECT` policy for `rentflow_app` (migration `20261210160000_users_visible_within_tenant`)                     |
| Tables without row-level security                     | 9     | The remainder: listed under [Platform-level tables](#platform-level-tables)                                                     |
| Exclusion constraints                                 | 2     | `EXCLUDE USING gist` in `20261209070932_bookings`                                                                               |
| Triggers                                              | 18    | `CREATE TRIGGER` and `CREATE CONSTRAINT TRIGGER` statements (identity 3, SaaS 2, catalogue and inventory 7, payments 6)         |
| Functions                                             | 9     | `CREATE FUNCTION` statements                                                                                                    |
| PostgreSQL enum types                                 | 66    | `enum` blocks in `schema.prisma`                                                                                                |

These are counts of statements in the migration files. They were not re-checked against a live database catalogue in this pass. The tenant-isolation integration suite has a schema check that fails if a table with a `tenant_id` column lacks forced row-level security or an equivalent lock-out (`apps/api/test/tenant-isolation.integration.spec.ts`).

## Conventions

| Topic            | Rule as built                                                                                                                                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Naming           | Tables `snake_case` plural, columns `snake_case`; Prisma models `PascalCase` with `@@map`                                                                                                                                 |
| Primary keys     | `uuid` with default `uuidv7()`. Exceptions: `platform_settings` (`key`), `business_settings` (`tenant_id`), `tenant_counters` and `idempotency_keys` (composite), the two join tables                                     |
| Tenant ownership | `tenant_id uuid NOT NULL` and, on tables that are referenced, `UNIQUE (tenant_id, id)` so children can use composite foreign keys                                                                                         |
| Foreign keys     | Children reference `(tenant_id, parent_id)`. Stock rows reference a variant by `(tenant_id, product_id, id)`. The exceptions are listed under [Foreign keys that are not composite](#foreign-keys-that-are-not-composite) |
| Timestamps       | `timestamptz(6)`, stored in UTC. Display uses the business or branch timezone                                                                                                                                             |
| Money            | `numeric(12,2)` for amounts; `numeric(14,2)` for ledger `debit` and `credit`. Percentages `numeric(5,2)` (tax rate) and `numeric(6,2)` (pricing adjustment). No floating-point columns                                    |
| Deletion         | No `deleted_at` columns. Customers, categories and products are archived by status; financial and history rows cannot be deleted (see [Append-only and protected records](#append-only-and-protected-records))            |
| Enums            | PostgreSQL enums for closed sets. Notification events and audit actions are text keys                                                                                                                                     |
| Flexible data    | `jsonb` for category attribute values, rate tiers, rule conditions, pricing snapshots, readings; each has a `jsonb_typeof` check where its shape matters                                                                  |
| Case-insensitive | `citext` for `tenants.slug`, `users.email`, invitation and login emails, `customers.email`, `tenant_domains.domain`                                                                                                       |
| Extensions       | `btree_gist` (used by the exclusion constraints), `citext` (used), `pg_trgm` (installed, not used by any index)                                                                                                           |

In the tables below, **T** means tenant-owned (has `tenant_id`, forced row-level security, `tenant_isolation` policy) and **P** means platform-level.

## Identity and access

Migration `20261209011807_identity`.

| Table                 | Scope | Purpose and key columns                                                                                                                                                                                                          |
| --------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`               | P     | One person, one sign-in, independent of any business. `email` unique, `password_hash`, names, `status` (ACTIVE, DISABLED), `is_platform_admin`, `email_verified_at`, `failed_login_count`, `locked_until`, `password_changed_at` |
| `tenants`             | T\*   | A business. `slug` unique (format checked), `name`, `status` (PENDING, ACTIVE, SUSPENDED, ARCHIVED), `currency`, `timezone`, approval and suspension timestamps. \*Policy is on `id`: a business sees only its own row           |
| `tenant_memberships`  | T     | Joins a user to a business. `status` (ACTIVE, SUSPENDED). Unique `(tenant_id, user_id)`                                                                                                                                          |
| `permissions`         | P     | The permission catalogue, synchronised from code by the seed. `key` unique, `module`, `description`                                                                                                                              |
| `roles`               | T     | Built-in (`is_system`) and custom roles of a business. Unique `(tenant_id, key)`; key format checked                                                                                                                             |
| `role_permissions`    | T     | Role to permission. Primary key `(role_id, permission_id)`; references the role by `(tenant_id, role_id)`                                                                                                                        |
| `user_roles`          | T     | Role assigned to a membership. Unique `(membership_id, role_id)`; composite keys to both                                                                                                                                         |
| `membership_branches` | T     | Branches a member is restricted to (none = every branch). Primary key `(membership_id, branch_id)`. Created in the SaaS migration                                                                                                |
| `user_invitations`    | T     | `email`, `role_id`, `token_hash` unique, `invited_by_id`, `expires_at`, `accepted_at`, `revoked_at`                                                                                                                              |
| `sessions`            | P     | One signed-in device. `user_id`, `tenant_id` (the business the session acts in, nullable), `user_agent`, `ip`, `last_used_at`, `expires_at`, `revoked_at`, `revoked_reason`                                                      |
| `refresh_tokens`      | P     | Rotation history of a session. `session_id`, `token_hash` unique, `expires_at`, `used_at`                                                                                                                                        |
| `verification_tokens` | P     | Email verification and password reset. `user_id`, `purpose`, `token_hash` unique, `expires_at`, `used_at`                                                                                                                        |
| `login_history`       | P     | Every sign-in attempt. `user_id` (nullable), `email`, `succeeded`, `reason`, `ip`, `user_agent`. Append-only                                                                                                                     |

## SaaS and billing

Migrations `20261209004828_init` (`platform_settings`) and `20261209015231_saas`.

| Table                   | Scope | Purpose and key columns                                                                                                                                                                                                                                    |
| ----------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `platform_settings`     | P     | Key and `jsonb` value. The tenant role has no access at all                                                                                                                                                                                                |
| `subscription_plans`    | P     | `key` unique, prices (monthly, annual), `trial_days`, limits (`max_users`, `max_branches`, `max_storage_mb`, `max_bookings_per_month`; null = unlimited), `features jsonb`, `is_public`, `is_active`. Read-only to the tenant role                         |
| `subscriptions`         | T     | One per business (`tenant_id` unique). `plan_id`, `status` (TRIALING, ACTIVE, PAST_DUE, CANCELLED, EXPIRED), `interval`, current period, `trial_ends_at`, `cancel_at_period_end`, pending plan change, `extra_users`, `extra_branches`, `extra_storage_mb` |
| `invoices`              | T     | Subscription invoices. `number` unique (from the `invoice_number_seq` sequence), `status` (OPEN, PAID, VOID), period, `subtotal`, `tax_rate`, `tax`, `total`, `due_at`, `paid_at`, `voided_at`                                                             |
| `invoice_lines`         | T     | `description`, `quantity`, `unit_amount`, `amount` (may be negative: a proration credit)                                                                                                                                                                   |
| `subscription_payments` | T     | Payments received for an invoice. `amount`, `method`, `reference`, `idempotency_key` unique, `received_at`, `recorded_by_id`. Append-only                                                                                                                  |

The four billing tables are tenant-owned for reading (a business sees its own subscription and invoices) but the tenant role cannot write them: every change goes through the platform connection.

## Organisation

Migration `20261209015231_saas`, with columns added by later migrations.

| Table               | Scope | Purpose and key columns                                                                                                                                                                                                                                                                                                                   |
| ------------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `branches`          | T     | `code` (unique per business, format checked), `name`, `status`, `is_default` (one per business, partial unique index), contact and address fields, `timezone` (null = the business's)                                                                                                                                                     |
| `business_settings` | T     | One row per business (primary key `tenant_id`). Legal and contact details, `tax_registration_no`, `tax_rate`, `tax_inclusive`, `business_hours jsonb`, policy texts, `handover_payment` (NONE, DEPOSIT, FULL), site switches and wording, `online_hold_minutes` (15 to 10080), `payment_instructions`, `reminder_hours_before` (1 to 168) |
| `holidays`          | T     | `date`, `name`, `branch_id` (null = every branch). Unique `(tenant_id, date, branch_id)` with nulls not distinct                                                                                                                                                                                                                          |

## Customers

| Table                | Scope | Purpose and key columns                                                                                                                                                                                                                                                                               | Migration  |
| -------------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| `customers`          | T     | `user_id` (the customer's own sign-in, nullable; unique per business), `type` (INDIVIDUAL, COMPANY), names, `company_name`, `email` (unique per business), `phone`, `group_tag`, `notify_email`, `notify_sms`, `status` (ACTIVE, BLOCKED, ARCHIVED), `notes`                                          | bookings   |
| `customer_addresses` | T     | `label`, address fields, `is_default` (one per customer, partial unique index)                                                                                                                                                                                                                        | storefront |
| `customer_documents` | T     | An identity or other document on file: `document_id` (the file), `type`, `label`, `reference_hint` (a few characters, not the document number), `expires_on`, `verified_at`, `verified_by_id`                                                                                                         | rentals    |
| `customer_requests`  | T     | What a customer asked for in the portal: `booking_id` (required except SUPPORT), `type` (CANCELLATION, RESCHEDULE, EXTENSION, SUPPORT), `status` (OPEN, RESOLVED, DECLINED, WITHDRAWN), `message`, requested period, `response`, `handled_by_id`, `handled_at`. One open request per booking and type | storefront |

## Catalogue

Migration `20261209040000_catalog_inventory`.

| Table                 | Scope | Purpose and key columns                                                                                                                                                                                                                                                     |
| --------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rental_categories`   | T     | `parent_id` (one level only, by trigger), `slug` (unique per business), `name`, `inventory_model` (the default for its products), `status`, `settings jsonb`, `sort_order`                                                                                                  |
| `category_attributes` | T     | The configurable fields of a category: `key` (unique per category), `label`, `data_type` (TEXT, NUMBER, BOOLEAN, DATE, SELECT, MULTI_SELECT), `scope` (PRODUCT, ASSET, BOOKING), `is_required`, `options`, `validation`, `unit`, `help_text`                                |
| `rental_products`     | T     | `category_id`, `slug` and `sku` (unique per business), `name`, `description`, `inventory_model` (SERIALIZED, QUANTITY, RESOURCE; fixed once stocked, by trigger), `attributes jsonb`, `replacement_value`, `status` (DRAFT, ACTIVE, ARCHIVED). No category-specific columns |
| `product_variants`    | T     | `product_id`, `name` (unique per product), `sku`, `barcode`, `is_active`                                                                                                                                                                                                    |
| `product_links`       | T     | Bundle components, accessories and add-on products: `product_id`, `linked_product_id`, `type`, `quantity`, `is_required`                                                                                                                                                    |
| `store_images`        | T     | Logo, banner and product pictures of the public site: `kind`, `product_id` (set exactly when PRODUCT), `status` (PENDING, READY), `storage_key` unique, `file_name`, `mime_type` (png, jpeg, webp by check), `size_bytes`, `alt_text`, `sort_order`. Migration `storefront` |

## Inventory and resources

Migration `20261209040000_catalog_inventory`.

| Table                 | Scope | Purpose and key columns                                                                                                                                                                                                                                                                                  |
| --------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `assets`              | T     | Serialized units. `product_id`, `variant_id`, `branch_id`, `asset_tag` (unique per business), `serial_number`, `barcode`, `attributes jsonb`, `condition` (physical), `operational_status` (AVAILABLE, MAINTENANCE, DAMAGED, LOST, RETIRED), purchase and replacement values, `retired_at`               |
| `asset_conditions`    | T     | History of physical condition: `asset_id`, `condition`, `notes`, `recorded_by_id`, `recorded_at`. Append-only                                                                                                                                                                                            |
| `inventory_balances`  | T     | Counted stock per product, variant and branch: `quantity_total`, `quantity_unavailable`. Unique per `(tenant, product, variant, branch)` with nulls not distinct. This is the row the allocation transaction locks                                                                                       |
| `inventory_movements` | T     | Every change to stock and assets: `type` (RECEIPT, ADJUSTMENT, WRITE_OFF, TRANSFER_OUT, TRANSFER_IN, MARK_UNAVAILABLE, MARK_AVAILABLE, ASSET_REGISTERED, ASSET_STATUS_CHANGED, ASSET_RETIRED), `quantity_delta`, `unavailable_delta`, `transfer_id`, `reason`, `details`, `performed_by_id`. Append-only |
| `bookable_resources`  | T     | Courts, rooms, venues. `product_id`, `branch_id`, `code` (unique per business), `name`, `capacity`, `attributes jsonb`, `status` (ACTIVE, MAINTENANCE, INACTIVE)                                                                                                                                         |
| `resource_schedules`  | T     | Weekly opening of a resource: `day_of_week` (0 to 6), `opens_minute`, `closes_minute`, `slot_minutes` (5 to 1440)                                                                                                                                                                                        |

Physical condition (`assets.condition`), operational status (`assets.operational_status`) and booking allocation (`booking_allocations`) are three separate facts. `RESERVED` and `RENTED` are not stored statuses: they are derived from allocations and open rental items.

## Pricing and rental rules

Migration `20261209060000_pricing`. See [pricing](../modules/pricing.md).

| Table              | Scope | Purpose and key columns                                                                                                                                                                                                                                                                                                |
| ------------------ | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rental_rates`     | T     | `product_id`, `variant_id`, `branch_id` (nulls = any), `unit` (HALF_HOUR, HOUR, DAY, WEEK, MONTH, FIXED), `amount`, `tiers jsonb`. One rate per scope and unit (unique, nulls not distinct)                                                                                                                            |
| `pricing_rules`    | T     | `name`, `type` (PEAK, OFF_PEAK, WEEKEND, HOLIDAY, SEASONAL, CUSTOMER, LONG_TERM), scope (`category_id` or `product_id`, `branch_id`), `conditions jsonb`, `adjustment_percent` (−100 to 1000), `priority`, `is_active`                                                                                                 |
| `add_ons`          | T     | `name` (unique per business), `pricing_type` (FLAT, PER_HOUR, PER_DAY, PERCENT), `amount`, `is_mandatory`, scope, `is_active`                                                                                                                                                                                          |
| `discounts`        | T     | Discount codes: `code` (upper case, unique per business), `type` (PERCENT, FIXED), `value`, `min_subtotal`, `max_uses`, `used_count` (never above `max_uses`, by check), validity window, `is_active`                                                                                                                  |
| `rental_rule_sets` | T     | One per scope (business default, category, or product; unique, nulls not distinct). Durations, lead time, booking horizon, preparation, cleaning and return buffers, business-hours switch, deposit type and value, late-fee settings, `cancellation_tiers jsonb`, `extension_allowed`. Every value nullable = inherit |
| `blackout_dates`   | T     | `start_date`, `end_date`, `reason`, scope (`category_id` or `product_id`, `branch_id`)                                                                                                                                                                                                                                 |

## Bookings

Migration `20261209070932_bookings`. See [booking](../modules/booking.md).

| Table                    | Scope | Purpose and key columns                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------ | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bookings`               | T     | `reference` (unique per business), `customer_id`, `branch_id`, `channel` (ONLINE, STAFF, WALK_IN, API), `status` (DRAFT, PENDING, CONFIRMED, CHECKED_OUT, COMPLETED, CANCELLED, REJECTED, EXPIRED, NO_SHOW), period, `currency`, `rental_charges`, `deposit_amount`, `total_amount`, discount fields, `hold_expires_at`, `recurrence_id`, `customer_note`, `cancellation_reason` |
| `booking_items`          | T     | One line per product: `product_id`, `variant_id`, `quantity`, period, amounts, `pricing_snapshot jsonb` (the stored price breakdown)                                                                                                                                                                                                                                             |
| `booking_allocations`    | T     | What is set aside: `kind` (ASSET, RESOURCE, QUANTITY, BLOCK), exactly one of `asset_id`, `resource_id`, `balance_id`, `quantity`, `starts_at`, `ends_at` (buffers included), `active`, `reason`, `released_at`. Blocks (blocked time and maintenance) have no booking line                                                                                                       |
| `booking_status_history` | T     | `from_status`, `to_status`, `actor_id` (null = automatic), `reason`. Append-only                                                                                                                                                                                                                                                                                                 |
| `booking_notes`          | T     | Internal notes: `author_id`, `body`                                                                                                                                                                                                                                                                                                                                              |

A hold is not a table: it is `bookings.hold_expires_at` on a pending booking whose allocations are the hold. A series is separate bookings sharing `recurrence_id`.

## Rentals and inspections

Migration `20261209104435_rentals`. See [rentals](../modules/rentals.md).

| Table                 | Scope | Purpose and key columns                                                                                                                                                                                                                                                          |
| --------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rental_transactions` | T     | One per booking handed over (unique `(tenant_id, booking_id)`). `status` (ACTIVE, RETURNED), `checked_out_at`, `due_at`, `returned_at`, who did each, `without_contract`, notes. Overdue is derived, not stored                                                                  |
| `rental_items`        | T     | What went out: `booking_item_id`, exactly one of `asset_id`, `resource_id`, `balance_id`, `quantity`, `quantity_damaged`, `quantity_missing`, `out_readings`, `in_readings` (null while out), conditions                                                                         |
| `rental_extensions`   | T     | `previous_due_at`, `new_due_at`, `price_delta`, `snapshot jsonb`, `reason`, `charge_id`. Append-only                                                                                                                                                                             |
| `rental_charges`      | T     | Extra charges: `type` (EXTENSION, LATE_FEE, DAMAGE, MISSING_ITEM, SERVICE), `description`, `amount` (> 0), `status` (PENDING, WAIVED), `waived_reason`. Never deleted                                                                                                            |
| `rental_contracts`    | T     | Agreements of a booking: `number` (unique per business), `template_id`, `template_version`, `document_id` (the PDF), `status` (ISSUED, ACKNOWLEDGED, VOID), `acknowledged_at`, `acknowledgment jsonb`, `signature_provider`, `signature_ref`. One not-void agreement per booking |
| `inspections`         | T     | `rental_id`, `rental_item_id`, `asset_id`, `type` (CHECK_OUT, CHECK_IN), `condition`, `notes`, `performed_by_id`, `performed_at`                                                                                                                                                 |
| `inspection_items`    | T     | Checklist lines: `label`, `result` (OK, ISSUE, NOT_APPLICABLE), `notes`                                                                                                                                                                                                          |
| `inspection_photos`   | T     | `inspection_id`, `document_id` (a photograph belongs to one inspection)                                                                                                                                                                                                          |
| `damage_reports`      | T     | `rental_id`, `inspection_id`, `asset_id`, `severity` (MINOR, MODERATE, MAJOR, TOTAL_LOSS), `description`, `estimated_cost`, `charge_id` (unique: one report per charge), `status` (REPORTED, RESOLVED)                                                                           |

## Financial

Migration `20261209112835_payments`. See [payments](../modules/payments.md).

| Table                 | Scope | Purpose and key columns                                                                                                                                                                                                                                                                                                      |
| --------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `payments`            | T     | `booking_id`, `customer_id`, `branch_id`, `method` (CASH, BANK_TRANSFER, E_WALLET, CARD_TERMINAL, ONLINE), `provider` (`manual` or a gateway key), `provider_ref` (unique with provider), `checkout_url`, `amount`, `currency`, `status` (PENDING, SUCCEEDED, FAILED), `reference`, `received_at`, who recorded and verified |
| `payment_allocations` | T     | What a payment paid for: `target_type` (BOOKING, DEPOSIT, CHARGE), `charge_id` (set exactly for CHARGE), `amount`. One row per target per payment. Append-only                                                                                                                                                               |
| `deposit_movements`   | T     | `booking_id`, `type` (COLLECTED, DEDUCTED, REFUNDED), `amount`, `payment_id`, `charge_id`, `refund_id`, `reason`. Append-only. The deposit held is collected − deducted − refunded and is never stored                                                                                                                       |
| `refunds`             | T     | `booking_id`, `payment_id`, `target_type`, `charge_id`, `amount`, `method`, `provider`, `provider_ref`, `status` (PENDING, SUCCEEDED, FAILED), `reason`, `processed_at`                                                                                                                                                      |
| `ledger_accounts`     | T     | Chart of accounts of a business: `code` (unique per business), `name`, `type` (ASSET, LIABILITY, REVENUE, EXPENSE)                                                                                                                                                                                                           |
| `financial_ledger`    | T     | Double-entry lines: `entry_id`, `account_id`, `debit`, `credit` (exactly one above zero), `currency`, `source_type`, `source_id`, `booking_id`, `branch_id`, `description`, `posted_at`. Append-only; each entry must balance                                                                                                |
| `receipts`            | T     | `payment_id` (unique), `number` (unique per business), `document_id` (the PDF). Append-only                                                                                                                                                                                                                                  |
| `tenant_counters`     | T     | Gapless per-business numbering: `(tenant_id, name)`, `value`                                                                                                                                                                                                                                                                 |
| `idempotency_keys`    | T     | `(tenant_id, key)`, `scope`, `request_hash`, `response jsonb`, `expires_at`                                                                                                                                                                                                                                                  |
| `webhook_events`      | P     | Gateway notifications: `provider`, `event_id` (unique together), `type`, `tenant_id` (filled once known), `payload`, `outcome`, `detail`, `processed_at`. The tenant role has no access                                                                                                                                      |

There is no `deposits` table: the deposit required is `bookings.deposit_amount`, and what happened to it is `deposit_movements`. Derived totals (paid, owed, held) are computed from these rows; none is stored as the only source.

## Documents

| Table                | Scope | Purpose and key columns                                                                                                                                                                                                                                                                                    | Migration |
| -------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `documents`          | T     | A private file: `kind` (CONTRACT, RECEIPT, INSPECTION_PHOTO, CUSTOMER_DOCUMENT, BOOKING_ATTACHMENT, MAINTENANCE_PHOTO), `status` (PENDING, READY), `storage_key` unique, `file_name`, `mime_type`, `size_bytes`, `checksum`, exactly one of `booking_id`, `customer_id`, `work_order_id`, `uploaded_by_id` | rentals   |
| `document_downloads` | T     | One row per download link handed out: `document_id`, `user_id`, `ip_address`. Append-only                                                                                                                                                                                                                  | rentals   |
| `document_templates` | T     | Agreement wording: `type` (RENTAL_AGREEMENT), `name`, `version` (unique per business and type), `body`, `is_active` (one per type, partial unique index)                                                                                                                                                   | rentals   |

## Maintenance

Migrations `20261210085900_maintenance_photo_kind` (adds a document kind) and `20261210090000_maintenance_notifications`. See [maintenance](../modules/maintenance.md).

| Table                     | Scope | Purpose and key columns                                                                                                                                                                                                                                                                                                                                          |
| ------------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `maintenance_requests`    | T     | `number` (unique per business), `branch_id`, one of `asset_id` or `resource_id`, `source` (MANUAL, DAMAGE_REPORT, SCHEDULE), `damage_report_id`, `title`, `description`, `priority`, `status` (OPEN, IN_PROGRESS, RESOLVED, REJECTED), `resolution`, `closed_at`                                                                                                 |
| `maintenance_work_orders` | T     | `number`, `branch_id`, one of `asset_id` or `resource_id`, `request_id`, `schedule_id`, `type` (REPAIR, PREVENTIVE, INSPECTION, CLEANING), `status` (SCHEDULED, IN_PROGRESS, COMPLETED, CANCELLED), `priority`, `out_of_service`, `assigned_to_id`, planned and actual times, `block_id` (its `BLOCK` allocation), `outcome`, `status_before`, `condition_after` |
| `maintenance_costs`       | T     | `work_order_id`, `type` (LABOR, PARTS, EXTERNAL, OTHER), `description`, `amount` (> 0)                                                                                                                                                                                                                                                                           |
| `maintenance_photos`      | T     | `work_order_id`, `document_id`, `stage` (BEFORE, AFTER)                                                                                                                                                                                                                                                                                                          |
| `maintenance_schedules`   | T     | One of `asset_id` or `resource_id`, `title`, `instructions`, `type`, `interval_days` (1 to 3650), `duration_minutes`, `out_of_service`, `lead_days`, `next_due_on`, `last_done_on`, `active`                                                                                                                                                                     |

## Notifications

Migration `20261210090000_maintenance_notifications`. See [notifications](../modules/notifications.md).

| Table                      | Scope | Purpose and key columns                                                                                                                                                                                                                                                                                                                             |
| -------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `notifications`            | T\*   | One message to one recipient on one channel: `event`, `channel` (EMAIL, SMS, IN_APP), `audience` (STAFF, CUSTOMER), `user_id`, `customer_id`, `recipient`, `subject`, `body`, `link`, `entity_type`, `entity_id`, `dedupe_key` unique, `status` (PENDING, SENT, FAILED, SKIPPED), `attempts`, `next_attempt_at`, `last_error`, `sent_at`, `read_at` |
| `notification_logs`        | T\*   | One row per delivery attempt: `notification_id`, `attempt`, `ok`, `detail`. The application roles cannot update it                                                                                                                                                                                                                                  |
| `notification_templates`   | T     | A business's own wording: `event`, `channel` (unique together per business), `subject`, `body`                                                                                                                                                                                                                                                      |
| `notification_preferences` | T     | Switches: `event`, `channel`, `enabled`, `user_id` (null = the business's switch; otherwise a staff member's own). One per scope, by two partial unique indexes                                                                                                                                                                                     |

\*`tenant_id` is nullable on `notifications` and `notification_logs` for platform messages. Under the policy a row with no tenant matches no business, so only the worker, on the platform connection, reads those.

## Assistant

Migration `20261210120000_ai_assistant`. See [the assistant](../modules/ai-assistant.md).

| Table                | Scope | Purpose and key columns                                                                                                                                                                       |
| -------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ai_conversations`   | T     | `user_id`, `title`. A conversation is private to its user (enforced in the service)                                                                                                           |
| `ai_messages`        | T     | `conversation_id`, `role` (USER, ASSISTANT), `content`, and for answers only `intent`, `confidence` (0 to 1), `provider`; `data jsonb`                                                        |
| `ai_feedback`        | T     | `message_id`, `user_id` (one rating per user and message), `rating` (HELPFUL, NOT_HELPFUL), `comment`                                                                                         |
| `ai_recommendations` | T     | `kind`, `permission` (what a reader must hold to see it), `title`, `detail`, `data`, `link`, `branch_id`, `dedupe_key` (unique per business), `status` (OPEN, DISMISSED, DONE), `resolved_at` |

## Audit

Migration `20261209011807_identity`.

| Table             | Scope | Purpose and key columns                                                                                                                                                               |
| ----------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `audit_logs`      | T\*   | Business actions: `actor_user_id`, `action`, `entity_type`, `entity_id`, `metadata jsonb`, `ip`, `request_id`. \*`tenant_id` is null for platform actions. Append-only for every role |
| `security_events` | P     | Authentication and authorisation anomalies: `type`, `user_id`, `tenant_id`, `ip`, `user_agent`, `metadata jsonb`. Append-only; unreadable by the tenant role                          |

## Public site

`store_images` is listed under Catalogue, `customer_addresses` and `customer_requests` under Customers.

| Table            | Scope | Purpose and key columns                                                                                                                                                                                   |
| ---------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tenant_domains` | T     | A business's own domain: `domain` unique across all businesses (lower-case host name, format checked), `verification_token`, `verified_at`, `last_checked_at`, `last_check_error`. Migration `storefront` |

## Platform-level tables

Ten tables are platform-level. Nine have no row-level security: `platform_settings`, `permissions`, `sessions`, `refresh_tokens`, `verification_tokens`, `login_history`, `security_events`, `subscription_plans`, `webhook_events`. They are protected by grants instead; see [Grants](#grants). The tenth, `users`, has a column grant and a row-level policy that limits what the tenant role sees; see [The users policy](#the-users-policy).

## What lives in raw SQL

Prisma's schema cannot express any of the following. Each is hand-written at the end of the migration that creates the table.

### Row-level security

For each of the 76 tables with a `tenant_id` column that the tenant role may touch:

```sql
ALTER TABLE <table> ENABLE ROW LEVEL SECURITY;
ALTER TABLE <table> FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON <table>
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
```

`tenants` has the same with `id = app_current_tenant_id()`. One policy covers every command. `app_current_tenant_id()` is `NULLIF(current_setting('app.tenant_id', true), '')::uuid`, so with no tenant set it is null and no row matches. `FORCE` applies the policy to the table owner too; only a role with `BYPASSRLS` (`rentflow_platform`) is exempt. See [tenant isolation](../security/tenant-isolation.md).

### Exclusion constraints

```sql
ALTER TABLE booking_allocations ADD CONSTRAINT booking_allocations_no_asset_overlap
  EXCLUDE USING gist (tenant_id WITH =, asset_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
  WHERE (active AND asset_id IS NOT NULL);

ALTER TABLE booking_allocations ADD CONSTRAINT booking_allocations_no_resource_overlap
  EXCLUDE USING gist (tenant_id WITH =, resource_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
  WHERE (active AND resource_id IS NOT NULL);
```

Ranges are half-open, so back-to-back bookings are allowed. Blocked time and maintenance are `BLOCK` rows in the same table and so share the constraints. Counted stock cannot use an exclusion constraint (overlap is allowed up to the quantity held): the allocation transaction locks the `inventory_balances` row and checks peak concurrent use.

### Unique indexes Prisma cannot express

| Index                                                    | Table                      | Rule                                                                                 |
| -------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------ |
| `branches_one_default_per_tenant`                        | `branches`                 | Partial: one `is_default` branch per business                                        |
| `holidays_unique_date`                                   | `holidays`                 | Nulls not distinct: one holiday per date per branch, where "all branches" is a value |
| `inventory_balances_unique_stock`                        | `inventory_balances`       | Nulls not distinct: one row per product, variant (or none) and branch                |
| `rental_rates_unique_scope`                              | `rental_rates`             | Nulls not distinct: one rate per product, variant, branch and unit                   |
| `rental_rule_sets_unique_scope`                          | `rental_rule_sets`         | Nulls not distinct: one rule set per scope                                           |
| `document_templates_one_active`                          | `document_templates`       | Partial: one active wording per type                                                 |
| `rental_items_asset_out_once`                            | `rental_items`             | Partial (`in_readings IS NULL`): an asset is out on one rental at a time             |
| `rental_contracts_one_current`                           | `rental_contracts`         | Partial (`status <> 'VOID'`): one agreement in force per booking                     |
| `payment_allocations_once`                               | `payment_allocations`      | Nulls not distinct: a payment names each target once                                 |
| `deposit_movements_payment_once`, `…_refund_once`        | `deposit_movements`        | Partial: a payment's deposit part, and a refund, are recorded once                   |
| `customer_addresses_one_default`                         | `customer_addresses`       | Partial: one default address per customer                                            |
| `customer_requests_one_open`                             | `customer_requests`        | Partial (`status = 'OPEN'`): one open request per booking and type                   |
| `maintenance_requests_one_per_damage`                    | `maintenance_requests`     | Partial: one request per damage report unless the earlier one was rejected           |
| `maintenance_work_orders_one_active_asset`, `…_resource` | `maintenance_work_orders`  | Partial: one out-of-service work order in progress per unit                          |
| `maintenance_work_orders_one_open_per_schedule`          | `maintenance_work_orders`  | Partial: one scheduled or in-progress work order per schedule                        |
| `notification_preferences_business`, `…_user`            | `notification_preferences` | Partial: one switch per event and channel for the business, and one per staff member |

### Check constraints

Every migration adds named `CHECK` constraints. The ones that carry a business rule:

| Area          | Rules                                                                                                                                                                                                                                                |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Formats       | Tenant slug, currency codes, role and plan keys, branch code, category and product slugs, attribute keys, discount code (upper case, 3 to 32), custom domain                                                                                         |
| Billing       | Prices and limits not negative; `invoices.total = subtotal + tax`; an invoice is PAID exactly when `paid_at` is set and VOID exactly when `voided_at` is set; `invoice_lines.amount = quantity * unit_amount`; payments above zero                   |
| Inventory     | `quantity_unavailable >= 0` and `quantity_total >= quantity_unavailable`; an asset is RETIRED exactly when `retired_at` is set; a category is not its own parent; schedule windows inside a day                                                      |
| Pricing       | Amounts not negative; percentages bounded; a rule, add-on, rule set or blackout names a category or a product, not both; `used_count <= max_uses`; duration and buffer values sane                                                                   |
| Bookings      | Periods end after they start; quantities above zero; amounts not negative; `booking_allocations_target_check`: each row names exactly the target its kind says, and a block has no booking line                                                      |
| Rentals       | `due_at > checked_out_at`; RETURNED exactly when `returned_at` is set; damaged plus missing not above quantity; one target per rental item; an acknowledged agreement has its time and record                                                        |
| Files         | Size above zero; a document belongs to exactly one booking, customer or work order, consistent with its kind; READY exactly when `ready_at` is set; site pictures are png, jpeg or webp                                                              |
| Money         | Payment, allocation, movement, refund and charge amounts above zero; an online payment has a gateway provider and a manual one does not; a ledger line has exactly one of debit or credit above zero; deposit movement links match the movement type |
| Maintenance   | One target per request, work order and schedule; planned end after planned start; status consistent with `started_at`, `completed_at` and `outcome`; only out-of-service work holds a block                                                          |
| Notifications | A staff message has a user and a customer message a customer; an email or text has a recipient; SENT exactly when `sent_at` is set                                                                                                                   |
| Assistant     | Confidence between 0 and 1; only an answer carries intent, confidence and provider; a suggestion is OPEN exactly when `resolved_at` is null                                                                                                          |

Not every booking total is checked by the database: `bookings` and `booking_items` have non-negative checks, but the equality "total = charges + deposit" that `DATABASE_DESIGN.md` mentions is not among the constraints in the migration.

### Triggers and functions

| Trigger                                                                                              | Table                                                                                                                                                                                | Effect                                                                                                         |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `…_append_only` (function `forbid_mutation`)                                                         | `audit_logs`, `login_history`, `security_events`, `subscription_payments`, `asset_conditions`, `inventory_movements`, `financial_ledger`, `deposit_movements`, `payment_allocations` | Refuses `UPDATE` and `DELETE` for every role                                                                   |
| `invoices_immutable_amounts`                                                                         | `invoices`                                                                                                                                                                           | Amounts, number, period and tenant of an issued invoice cannot change; status fields can                       |
| `rental_categories_single_level`                                                                     | `rental_categories`                                                                                                                                                                  | One level of subcategories                                                                                     |
| `assets_inventory_model`, `inventory_balances_inventory_model`, `bookable_resources_inventory_model` | `assets`, `inventory_balances`, `bookable_resources`                                                                                                                                 | A stock row must match its product's inventory model                                                           |
| `rental_products_model_fixed`                                                                        | `rental_products`                                                                                                                                                                    | The inventory model cannot change once anything is stocked                                                     |
| `financial_ledger_balanced` (deferred constraint trigger)                                            | `financial_ledger`                                                                                                                                                                   | At commit, the debits and credits of each entry must be equal and in one currency                              |
| `payments_guard`                                                                                     | `payments`                                                                                                                                                                           | Never deleted; amount, currency, booking, method and tenant never change; a status other than PENDING is final |
| `refunds_guard`                                                                                      | `refunds`                                                                                                                                                                            | Never deleted; amount and target never change; a status other than PENDING is final                            |

### Append-only and protected records

Two mechanisms, often both on the same table: a trigger that refuses the change for every role, and a `REVOKE` so the application roles lack the privilege in the first place.

| Table                                                                           | Trigger refuses update and delete | Privileges revoked from `rentflow_app` and `rentflow_platform`             |
| ------------------------------------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------- |
| `audit_logs`                                                                    | Yes                               | `UPDATE`, `DELETE`                                                         |
| `login_history`, `security_events`                                              | Yes                               | `UPDATE`, `DELETE` from `rentflow_platform`; the tenant role has no access |
| `subscription_payments`                                                         | Yes                               | `UPDATE`, `DELETE` from `rentflow_platform`; the tenant role is read-only  |
| `financial_ledger`, `deposit_movements`                                         | Yes                               | `UPDATE`, `DELETE`                                                         |
| `payment_allocations`, `inventory_movements`, `asset_conditions`                | Yes                               | `UPDATE`, `DELETE` (migration `20261210150000_append_only_records`)        |
| `booking_status_history`, `receipts`, `document_downloads`, `rental_extensions` | No                                | `UPDATE`, `DELETE` (same migration)                                        |
| `payments`, `refunds`                                                           | Guard trigger (see above)         | `DELETE` (same migration)                                                  |
| `rental_charges`                                                                | No                                | `DELETE` (same migration)                                                  |
| `notification_logs`                                                             | No                                | `UPDATE`                                                                   |

Rows in these tables can still disappear when a parent row is removed by a cascading foreign key, which runs with the table owner's rights. The security integration suite tries an `UPDATE` and a `DELETE` as the application role on `audit_logs`, `financial_ledger`, `deposit_movements` and the seven tables of `20261210150000_append_only_records`, and a `DELETE` on `payments`, `refunds` and `rental_charges`, and expects each to be refused (`apps/api/test/security.integration.spec.ts`).

### Grants

Default privileges set in `20261209004828_init` give both runtime roles `SELECT`, `INSERT`, `UPDATE`, `DELETE` on every table the migrator creates, and `USAGE`, `SELECT` on sequences. Later migrations narrow that:

| Object                                                                                  | `rentflow_app` after the migrations                                                                        |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `sessions`, `refresh_tokens`, `verification_tokens`, `login_history`, `security_events` | None                                                                                                       |
| `webhook_events`, `platform_settings`                                                   | None                                                                                                       |
| `users`                                                                                 | `SELECT` on `id`, `email`, `first_name`, `last_name`, `status` only, and only rows the policy below allows |
| `permissions`, `subscription_plans`                                                     | Read only                                                                                                  |
| `tenants`                                                                               | Read own row; `UPDATE` of `name`, `currency`, `timezone`, `updated_at` only; no insert or delete           |
| `subscriptions`, `invoices`, `invoice_lines`, `subscription_payments`                   | Read own rows only                                                                                         |
| Sequence `invoice_number_seq`                                                           | None (`rentflow_platform` has `USAGE`)                                                                     |

Schema `public` has `CREATE` revoked from `PUBLIC`; neither runtime role can create objects.

### The users policy

`users` has no `tenant_id`, so it cannot use the `tenant_isolation` policy. Migration `20261210160000_users_visible_within_tenant` enables row-level security on it (not forced) with one policy:

```sql
CREATE POLICY users_within_tenant ON users FOR SELECT TO rentflow_app USING (
  EXISTS (SELECT 1 FROM tenant_memberships m WHERE m.user_id = users.id)
  OR EXISTS (SELECT 1 FROM customers c WHERE c.user_id = users.id)
  OR EXISTS (SELECT 1 FROM audit_logs a WHERE a.actor_user_id = users.id)
);
```

Each of the three tables is itself under forced row-level security, so the tenant role sees only the members of the current business, its customers who have an account, and people who have acted in it; with no tenant set it sees no user. The same migration adds the index `audit_logs (tenant_id, actor_user_id)` that the third branch needs. Because the policy is not forced, the migrator is unaffected, and `rentflow_platform` bypasses it as everywhere else. The test "sees only the people connected to the current business" in `apps/api/test/tenant-isolation.integration.spec.ts` covers it.

### Foreign keys that are not composite

Tenant-owned children reference tenant-owned parents by `(tenant_id, id)` almost everywhere. The exceptions found in the schema and migrations:

| Foreign key                                                                                                                                     | Why it is single-column                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| References to `users` (`tenant_memberships`, `customers`, `notifications`, `notification_preferences`, `ai_conversations`, sessions and tokens) | `users` is platform-level and has no tenant                                                                                                                                              |
| References to `tenants`, `permissions`, `subscription_plans`                                                                                    | Platform-level parents                                                                                                                                                                   |
| `maintenance_work_orders.block_id` → `booking_allocations(id)`                                                                                  | `booking_allocations` has no `UNIQUE (tenant_id, id)`. Both rows are under row-level security, but the key itself does not stop a cross-tenant reference made on the platform connection |
| `notification_logs.notification_id` → `notifications(id)`                                                                                       | `tenant_id` is nullable on both                                                                                                                                                          |
| `invoices.subscription_id`, `refresh_tokens.session_id`                                                                                         | Parent has no composite unique key (one subscription per tenant; sessions are platform-level)                                                                                            |

Columns such as `created_by_id`, `recorded_by_id`, `actor_id` and `performed_by_id` hold a user id without a foreign key, so that history survives the removal of a user.

## Indexes

`schema.prisma` declares 130 `@@index` entries (counted before migration `20261210160000_users_visible_within_tenant`, which adds `audit_logs (tenant_id, actor_user_id)`), nearly all leading with `tenant_id`, in addition to the unique constraints above. The exclusion constraints provide GiST indexes on allocations. There are no trigram or `jsonb` GIN indexes: list searches use `ILIKE`, and attribute filters scan. Index use under load has not been measured.

## What is not here yet

- **Tables in the specification's list that were not created**: `tenant_usage` (usage is computed), `product_images` (replaced by `store_images`), `resource_blocks` and `booking_holds` (both are `booking_allocations` rows or columns), `taxes` (one rate in `business_settings`), `deposits` (see Financial), `tenant_domains` exists but as a tenant table, `support_tickets`.
- **Columns for multi-factor authentication.** None exist.
- **A `db:verify` script.** `DATABASE_DESIGN.md` describes one; the check exists instead as a test in the tenant-isolation integration suite.
- **Data retention.** The daily cleanup job removes expired idempotency keys, old webhook events and old delivery logs. Nothing removes old sessions, tokens, login history, notifications or audit entries.

## Differences from DATABASE_DESIGN.md

| DATABASE_DESIGN.md                                                                                | The migrations                                                                                                                 |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Money `numeric(14,2)`, rates `numeric(9,6)`                                                       | `numeric(12,2)` for amounts, `numeric(14,2)` only on ledger lines; percentages `numeric(5,2)` and `numeric(6,2)`               |
| `users.mfa_secret_enc`                                                                            | No such column                                                                                                                 |
| `sessions.refresh_token_hash`, `family_id`, `rotated_from`                                        | Tokens are rows of a separate `refresh_tokens` table; a session is the family                                                  |
| `plan_entitlements`, `subscription_addons`, `tenant_usage`, `support_tickets`, `support_messages` | Not created. Limits and features are columns of `subscription_plans`; extras are columns of `subscriptions`                    |
| `business_hours` table                                                                            | `business_settings.business_hours jsonb`; resources have `resource_schedules`                                                  |
| `holidays.is_closed`                                                                              | No such column: a holiday row means closed                                                                                     |
| `product_bundles`                                                                                 | `product_links` with a `type`                                                                                                  |
| `asset_transfers`                                                                                 | Not created: a transfer is two `inventory_movements` sharing `transfer_id`                                                     |
| `resource_blocks`, `resource_schedules.is_peak`                                                   | Blocks are `BLOCK` allocations; peak times are pricing rules                                                                   |
| `assets.qr_code`                                                                                  | No such column; the QR label is generated from the asset tag (not verified in this pass)                                       |
| `audit_logs.before`, `after`; `outbox_events`                                                     | One `metadata jsonb` column; no outbox table                                                                                   |
| `notification_templates` with nullable tenant for platform defaults                               | `tenant_id` is required; built-in wording is code. `notifications` and `notification_logs` are the ones with a nullable tenant |
| Maintenance: three tables, `maintenance_schedules` per product or asset                           | Five tables (`maintenance_costs`, `maintenance_photos` added); schedules are per asset or resource                             |
| `bookings` check `total = charges + deposit`                                                      | Not in the migration; only non-negative checks                                                                                 |
| Trigram GIN indexes, GIN on attributes, partial index for overdue rentals                         | None of these exist                                                                                                            |
| Soft delete with `deleted_at`                                                                     | No `deleted_at` columns; status values are used                                                                                |
| A `db:verify` script run in CI                                                                    | A schema check inside the integration tests                                                                                    |
