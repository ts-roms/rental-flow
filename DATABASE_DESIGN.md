# RentFlow — Database Design

PostgreSQL 18, managed through Prisma 7 migrations. Features Prisma cannot express (exclusion constraints, range columns, RLS policies, partial indexes, check constraints) are written as raw SQL inside the same migration files, so `prisma migrate deploy` reproduces the complete database.

## 1. Conventions

| Topic               | Rule                                                                                                                   |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Naming              | Tables `snake_case` plural; columns `snake_case`; Prisma models `PascalCase` mapped with `@@map`                       |
| Primary keys        | `uuid`, generated with `uuidv7()` (time-ordered, index-friendly)                                                       |
| Tenant ownership    | Every tenant-owned table has `tenant_id uuid NOT NULL` and `UNIQUE (tenant_id, id)`                                    |
| Foreign keys        | Tenant-owned children reference `(tenant_id, parent_id)` → `(tenant_id, id)`                                           |
| Timestamps          | `created_at`, `updated_at` as `timestamptz` (UTC). Display conversion uses the tenant timezone                         |
| Soft delete         | `deleted_at` only where records must remain referenced (customers, products, assets). Financial rows are never deleted |
| Money               | `numeric(14,2)` plus `currency char(3)`. Rates and percentages `numeric(9,6)`                                          |
| Enums               | PostgreSQL enums for closed sets (statuses); lookup tables for tenant-configurable sets                                |
| Flexible attributes | `jsonb` validated in the application against `category_attributes` definitions                                         |
| Extensions          | `btree_gist` (exclusion constraints), `pg_trgm` (search), `citext` (emails)                                            |

## 2. Tenant isolation at the database level

```sql
ALTER TABLE bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE bookings FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON bookings
  USING      (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);
```

Applied to every tenant-owned table by a migration helper. With `app.tenant_id` unset the expression is `NULL`, so no rows are visible or writable.

| Role                | Purpose                           | RLS                 |
| ------------------- | --------------------------------- | ------------------- |
| `rentflow_migrator` | Owns objects, runs migrations     | Not used at runtime |
| `rentflow_app`      | API and worker tenant paths       | Enforced            |
| `rentflow_platform` | Platform admin, cross-tenant jobs | `BYPASSRLS`         |

## 3. Tables by domain

`T` = tenant-owned (has `tenant_id` and RLS). `P` = platform-level.

### Identity

| Table                 | Scope                                               | Key columns and constraints                                                                                                    |
| --------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `users`               | P                                                   | `email citext UNIQUE`, `password_hash`, `email_verified_at`, `mfa_secret_enc`, `failed_login_count`, `locked_until`, `status`  |
| `tenant_memberships`  | T                                                   | `user_id`, `status`, `UNIQUE (tenant_id, user_id)` — links a platform user to a tenant                                         |
| `roles`               | T (system roles are copied per tenant, `is_system`) | `key`, `name`, `is_system`, `UNIQUE (tenant_id, key)`                                                                          |
| `permissions`         | P                                                   | `key UNIQUE` (for example `bookings.create`), `module`, `description`                                                          |
| `role_permissions`    | —                                                   | `(role_id, permission_id)` PK                                                                                                  |
| `user_roles`          | T                                                   | `membership_id`, `role_id` (`branch_id` scoping arrives with branches in Phase 3)                                              |
| `sessions`            | P                                                   | `user_id`, `tenant_id NULL`, `refresh_token_hash`, `family_id`, `rotated_from`, `user_agent`, `ip`, `expires_at`, `revoked_at` |
| `login_history`       | P                                                   | `user_id`, `succeeded`, `ip`, `user_agent`, `reason`                                                                           |
| `user_invitations`    | T                                                   | `email`, `role_id`, `token_hash`, `expires_at`, `accepted_at`                                                                  |
| `verification_tokens` | P                                                   | `user_id`, `purpose` (email verification, password reset), `token_hash`, `expires_at`, `used_at`                               |

### SaaS

| Table                                 | Scope | Key columns and constraints                                                                                       |
| ------------------------------------- | ----- | ----------------------------------------------------------------------------------------------------------------- |
| `tenants`                             | P     | `slug citext UNIQUE`, `name`, `status` (PENDING, ACTIVE, SUSPENDED, ARCHIVED), `currency`, `timezone`             |
| `tenant_domains`                      | T     | Built in Phase 9, tenant-scoped with RLS rather than platform-scoped: see "Public site and customer portal" below |
| `subscription_plans`                  | P     | `key UNIQUE`, `name`, `monthly_price`, `annual_price`, `currency`, `trial_days`, `is_public`                      |
| `plan_entitlements`                   | P     | `plan_id`, `key` (for example `limit.branches`, `feature.ai`), `value jsonb`, `UNIQUE (plan_id, key)`             |
| `subscriptions`                       | P     | `tenant_id`, `plan_id`, `status`, `billing_cycle`, `current_period_start/end`, `trial_ends_at`, `cancel_at`       |
| `subscription_addons`                 | P     | `subscription_id`, `key` (extra branches, users, storage), `quantity`, `unit_price`                               |
| `invoices`                            | P     | `tenant_id`, `number UNIQUE`, `status`, `subtotal`, `tax`, `total`, `due_at`, `paid_at`                           |
| `invoice_lines`                       | P     | `invoice_id`, `description`, `quantity`, `unit_price`, `amount`                                                   |
| `subscription_payments`               | P     | `invoice_id`, `provider`, `provider_ref`, `amount`, `status`, `UNIQUE (provider, provider_ref)`                   |
| `tenant_usage`                        | P     | `tenant_id`, `metric`, `period`, `value`, `UNIQUE (tenant_id, metric, period)`                                    |
| `support_tickets`, `support_messages` | P     | `tenant_id`, `status`, `priority`                                                                                 |
| `platform_settings`                   | P     | `key PK`, `value jsonb`                                                                                           |

### Organisation

| Table               | Scope | Key columns                                                                                                                              |
| ------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `branches`          | T     | `code`, `name`, address fields, `timezone NULL` (falls back to tenant), `status`, `UNIQUE (tenant_id, code)`                             |
| `business_settings` | T     | One row per tenant: branding, tax settings, booking, rental, cancellation, and notification policies (`jsonb` sections validated by Zod) |
| `business_hours`    | T     | `branch_id`, `day_of_week`, `opens`, `closes`                                                                                            |
| `holidays`          | T     | `branch_id NULL`, `date`, `name`, `is_closed`                                                                                            |

### Customers

The `customers` table was built in Phase 6 because bookings need it, `customer_documents` in Phase 7 (see Documents) and `customer_addresses` in Phase 9. `customer_notes` is still planned.

| Table                | Scope | Key columns                                                                                                                                                                                                                            |
| -------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `customers`          | T     | `user_id NULL` → `users` (the customer's sign-in, `UNIQUE (tenant_id, user_id)`, set null if the user is deleted), `type`, names, `company_name`, `email citext`, `phone`, `group_tag`, `status`, `notes`, `UNIQUE (tenant_id, email)` |
| `customer_addresses` | T     | Built in Phase 9: see "Public site and customer portal" below                                                                                                                                                                          |
| `customer_notes`     | T     | planned; a single `notes` column is used for now                                                                                                                                                                                       |

### Catalogue

| Table                 | Scope | Key columns                                                                                                                                                               |
| --------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rental_categories`   | T     | `parent_id NULL`, `slug`, `name`, `inventory_model` default, `settings jsonb` (duration, deposit, booking, inspection, document requirements), `UNIQUE (tenant_id, slug)` |
| `category_attributes` | T     | `category_id`, `key`, `label`, `data_type`, `is_required`, `validation jsonb`, `options jsonb`, `scope` (PRODUCT, ASSET, BOOKING), `sort_order`                           |
| `rental_products`     | T     | `category_id`, `slug`, `sku`, `name`, `description`, `inventory_model` (SERIALIZED, QUANTITY, RESOURCE), `attributes jsonb`, `replacement_value`, `status`                |
| `product_variants`    | T     | `product_id`, `sku`, `name`, `attributes jsonb`                                                                                                                           |
| `product_images`      | T     | Not created. Product pictures are rows of `store_images` (Phase 9)                                                                                                        |
| `product_bundles`     | T     | `bundle_product_id`, `component_product_id`, `quantity`                                                                                                                   |

### Inventory

| Table                 | Scope | Key columns                                                                                                                                                                                                                     |
| --------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `assets`              | T     | `product_id`, `variant_id NULL`, `branch_id`, `asset_tag`, `serial_number`, `barcode`, `qr_code`, `attributes jsonb`, `condition` (physical), `operational_status` (AVAILABLE … RETIRED), `UNIQUE (tenant_id, asset_tag)`       |
| `asset_conditions`    | T     | `asset_id`, `condition`, `notes`, `recorded_by`, `recorded_at` — history of physical condition                                                                                                                                  |
| `inventory_balances`  | T     | `product_id`, `variant_id NULL`, `branch_id`, `quantity_total`, `quantity_unavailable`, `UNIQUE (tenant_id, product_id, variant_id, branch_id)`, `CHECK (quantity_total >= quantity_unavailable AND quantity_unavailable >= 0)` |
| `inventory_movements` | T     | `balance_id` or `asset_id`, `type` (ADJUSTMENT, TRANSFER_OUT, TRANSFER_IN, …), `quantity`, `reason`, `reference` — append-only                                                                                                  |
| `asset_transfers`     | T     | `asset_id`, `from_branch_id`, `to_branch_id`, `status`                                                                                                                                                                          |

Physical **condition**, **operational status**, and **booking allocation** are three separate facts held in three places (`assets.condition`, `assets.operational_status`, `booking_allocations`).

### Resources

| Table                | Scope | Key columns                                                                                                                             |
| -------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `bookable_resources` | T     | `product_id`, `branch_id`, `name`, `capacity`, `attributes jsonb`, `status`                                                             |
| `resource_schedules` | T     | `resource_id`, `day_of_week`, `opens`, `closes`, `slot_minutes`, `is_peak`                                                              |
| `resource_blocks`    | T     | `resource_id`, `period tstzrange`, `reason` — mirrored into `booking_allocations` so blocks and bookings share one exclusion constraint |

### Pricing

As built in Phase 5. See [docs/modules/pricing.md](docs/modules/pricing.md).

| Table              | Scope | Key columns                                                                                                                                                                                                  |
| ------------------ | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `rental_rates`     | T     | `product_id`, `variant_id NULL`, `branch_id NULL`, `unit` (HALF_HOUR … MONTH, FIXED), `amount`, `tiers jsonb`; unique per scope and unit                                                                     |
| `pricing_rules`    | T     | `name`, `type` (PEAK, OFF_PEAK, WEEKEND, HOLIDAY, SEASONAL, CUSTOMER, LONG_TERM), `category_id NULL`, `product_id NULL`, `branch_id NULL`, `conditions jsonb`, `adjustment_percent`, `priority`, `is_active` |
| `add_ons`          | T     | `name`, `pricing_type` (FLAT, PER_HOUR, PER_DAY, PERCENT), `amount`, `is_mandatory`, `category_id NULL`, `product_id NULL`, `is_active`                                                                      |
| `discounts`        | T     | `code`, `type`, `value`, `min_subtotal`, `max_uses`, `used_count`, `valid_from/to`, `is_active`                                                                                                              |
| `rental_rule_sets` | T     | `category_id NULL`, `product_id NULL` (both NULL: business default); durations, notice, buffers, deposit, late fee, `cancellation_tiers jsonb`; every value nullable = inherit                               |
| `blackout_dates`   | T     | `start_date`, `end_date`, `reason`, `category_id NULL`, `product_id NULL`, `branch_id NULL`                                                                                                                  |

Changes from the original plan:

- `deposit_policies` and `late_fee_policies` became columns of `rental_rule_sets`, so every rental rule inherits the same way (product → category → business).
- `taxes` was not created. The single tax rate in `business_settings` is used; a tax table is only needed for per-category tax.
- Tiered and branch pricing are not rule types: tiers live on the rate, and a branch has its own rates or branch-scoped rules.
- `rental_rates.min_units/max_units` were dropped in favour of the duration limits in `rental_rule_sets`.

### Booking

As built in Phase 6. See [docs/modules/booking.md](docs/modules/booking.md).

| Table                    | Scope | Key columns                                                                                                                                                                                                                                                                                  |
| ------------------------ | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bookings`               | T     | `reference`, `customer_id`, `branch_id`, `channel`, `status`, `starts_at`, `ends_at`, `currency`, `rental_charges`, `deposit_amount`, `total_amount`, `discount_id NULL`, `discount_code`, `discount_counted`, `hold_expires_at NULL`, `recurrence_id NULL`, `UNIQUE (tenant_id, reference)` |
| `booking_items`          | T     | `booking_id`, `product_id`, `variant_id NULL`, `quantity`, `starts_at`, `ends_at`, `rental_charges`, `deposit_amount`, `total_amount`, `pricing_snapshot jsonb`                                                                                                                              |
| `booking_allocations`    | T     | `booking_item_id NULL`, `kind` (ASSET, RESOURCE, QUANTITY, BLOCK), `asset_id NULL`, `resource_id NULL`, `balance_id NULL`, `quantity`, `starts_at`, `ends_at`, `active`, `reason`, `released_at NULL`                                                                                        |
| `booking_status_history` | T     | `booking_id`, `from_status NULL`, `to_status`, `actor_id NULL` (NULL = automatic), `reason`                                                                                                                                                                                                  |
| `booking_notes`          | T     | `booking_id`, `author_id`, `body`                                                                                                                                                                                                                                                            |

**Double-booking constraints** (raw SQL in the migration):

```sql
ALTER TABLE booking_allocations
  ADD CONSTRAINT booking_allocations_no_asset_overlap
  EXCLUDE USING gist (tenant_id WITH =, asset_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
  WHERE (active AND asset_id IS NOT NULL);

ALTER TABLE booking_allocations
  ADD CONSTRAINT booking_allocations_no_resource_overlap
  EXCLUDE USING gist (tenant_id WITH =, resource_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
  WHERE (active AND resource_id IS NOT NULL);
```

`booking_allocations_target_check` makes each row name exactly the target its kind says (a block names one asset or one resource and no booking line). Other CHECKs: periods end after they start, quantities are positive, amounts are not negative and `total = charges + deposit`.

Quantity allocations cannot use an exclusion constraint (overlap is allowed up to capacity). The allocation transaction locks the `inventory_balances` row `FOR UPDATE`, then checks peak concurrent usage across the requested period before inserting.

Changes from the original plan:

- `period tstzrange` became two columns, `starts_at` and `ends_at`, which Prisma can read and index; the constraints build the range from them.
- The pricing snapshot lives on each line, not on the booking. Booking totals are stored sums of the lines and are checked by a constraint.
- `booking_addons` was not created: add-ons are lines of the stored quote.
- `booking_holds` was not created: a hold is `bookings.hold_expires_at` on a pending booking, whose allocations are the hold.
- `booking_recurrences` was not created: a series is separate bookings sharing `recurrence_id`. There is no open-ended rule to store.
- `booking_attachments` and `waitlist_entries` are deferred (Phases 7 and 9).

### Rentals

Built in Phase 7 (`20261209104435_rentals`). All tables: forced row-level security, composite foreign keys.

| Table                 | Scope | Key columns                                                                                                                                                                                                                   |
| --------------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rental_transactions` | T     | `booking_id` (unique per tenant), `branch_id`, `customer_id`, `status` (ACTIVE, RETURNED), `checked_out_at`, `due_at`, `returned_at`, `checked_out_by_id`, `checked_in_by_id`, `without_contract`, notes                      |
| `rental_items`        | T     | `rental_id`, `booking_item_id`, exactly one of `asset_id` / `resource_id` / `balance_id`, `quantity`, `quantity_damaged`, `quantity_missing`, `out_readings jsonb`, `in_readings jsonb NULL`, `out_condition`, `in_condition` |
| `rental_extensions`   | T     | `rental_id`, `previous_due_at`, `new_due_at`, `price_delta`, `snapshot jsonb`, `reason`, `charge_id NULL`                                                                                                                     |
| `rental_charges`      | T     | `rental_id`, `type` (EXTENSION, LATE_FEE, DAMAGE, MISSING_ITEM, SERVICE), `description`, `amount > 0`, `status` (PENDING, WAIVED), `waived_reason`                                                                            |
| `rental_contracts`    | T     | `booking_id`, `number` (unique per tenant), `template_id`, `template_version`, `document_id`, `status` (ISSUED, ACKNOWLEDGED, VOID), `acknowledged_at`, `acknowledgment jsonb`, `signature_provider`, `signature_ref`         |

- `rental_items_asset_out_once`: unique on `(tenant_id, asset_id)` where `in_readings IS NULL` — an asset cannot be out on two rentals. `in_readings` is always set at return, at least to `{}`.
- `rental_contracts_one_current`: unique on `(tenant_id, booking_id)` where `status <> 'VOID'`.
- Overdue is derived (`status = 'ACTIVE' AND due_at < now()`), not stored.

Changes from the plan: agreements hang off the booking, not the rental, because the agreement is acknowledged before hand-over. Extensions have no status: they are applied or refused in one step. `EXTENSION` was added as a charge type. Charges have no `PAID` state yet; payment allocation arrives in Phase 8.

### Inspections

| Table               | Scope | Key columns                                                                                                                           |
| ------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `inspections`       | T     | `rental_id`, `rental_item_id`, `asset_id NULL`, `type` (CHECK_OUT, CHECK_IN), `condition`, `notes`, `performed_by_id`, `performed_at` |
| `inspection_items`  | T     | `inspection_id`, `label`, `result` (OK, ISSUE, NOT_APPLICABLE), `notes`, `sort_order`                                                 |
| `inspection_photos` | T     | `inspection_id`, `document_id` (unique: a photograph belongs to one inspection)                                                       |
| `damage_reports`    | T     | `rental_id`, `inspection_id`, `asset_id NULL`, `severity`, `description`, `estimated_cost`, `charge_id NULL`, `status`                |

Changes from the plan: photographs are their own table instead of a column on checklist items. Routine inspections outside a rental are deferred to Phase 10.

### Financial

Built in Phase 8. Details and posting rules: `docs/modules/payments.md`.

| Table                 | Scope | Key columns                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `payments`            | T     | `booking_id`, `customer_id`, `branch_id`, `method` (CASH, BANK_TRANSFER, E_WALLET, CARD_TERMINAL, ONLINE), `provider` (`manual` or a gateway key), `provider_ref`, `checkout_url`, `amount > 0`, `currency`, `status` (PENDING, SUCCEEDED, FAILED), `reference`, `received_at`, `recorded_by_id`, `verified_by_id`. `UNIQUE (provider, provider_ref)`. A trigger stops deletion and any change to amount, currency, booking, method, or a final status |
| `payment_allocations` | T     | `payment_id`, `target_type` (BOOKING, DEPOSIT, CHARGE), `charge_id` (set exactly when CHARGE), `amount > 0`. One row per target per payment. Append-only                                                                                                                                                                                                                                                                                               |
| `deposit_movements`   | T     | `booking_id`, `type` (COLLECTED, DEDUCTED, REFUNDED), `amount > 0`, `payment_id` (COLLECTED), `charge_id` (DEDUCTED; null = rental charges), `refund_id` (REFUNDED), `reason`. Append-only. Held = collected − deducted − refunded, never stored                                                                                                                                                                                                       |
| `refunds`             | T     | `booking_id`, `payment_id` (required except a deposit paid back by hand), `target_type`, `charge_id`, `amount > 0`, `method`, `provider`, `provider_ref`, `status`, `reason`, `processed_at`. A trigger stops deletion and changes to amount, target, or a final status                                                                                                                                                                                |
| `ledger_accounts`     | T     | `code`, `name`, `type` (ASSET, LIABILITY, REVENUE, EXPENSE). `UNIQUE (tenant_id, code)`. Created per business on first posting                                                                                                                                                                                                                                                                                                                         |
| `financial_ledger`    | T     | One row per side: `entry_id`, `account_id`, `debit`, `credit` (exactly one above zero), `currency`, `source_type`, `source_id`, `booking_id`, `branch_id`, `description`, `posted_at`. Append-only. A deferred constraint trigger refuses an entry whose debits and credits differ                                                                                                                                                                     |
| `receipts`            | T     | `payment_id` (unique), `number` (unique per business), `document_id`                                                                                                                                                                                                                                                                                                                                                                                   |
| `tenant_counters`     | T     | `(tenant_id, name)`, `value`. Gapless numbering; used for receipt numbers                                                                                                                                                                                                                                                                                                                                                                              |
| `idempotency_keys`    | T     | `(tenant_id, key)`, `scope`, `request_hash`, `response jsonb`, `expires_at`                                                                                                                                                                                                                                                                                                                                                                            |
| `webhook_events`      | P     | `provider`, `event_id`, `type`, `tenant_id NULL`, `payload`, `outcome`, `detail`, `processed_at`. `UNIQUE (provider, event_id)`. No rights for `rentflow_app`                                                                                                                                                                                                                                                                                          |

Also: `business_settings.handover_payment` (NONE, DEPOSIT, FULL; default FULL) and document kind `RECEIPT`.

Deposits post to a **liability** account (`Customer deposits held`), never to revenue. A deduction moves value from that liability to revenue; a refund moves it to cash.

Changed from the plan:

- No `deposits` header table. The amount required is `bookings.deposit_amount`; movements hang off the booking.
- Idempotency keys live in their own table and cover deposit deductions too, instead of a column on `payments` and `refunds`.
- A refund names one target (`target_type`, `charge_id`) so income and tax can be reversed exactly; there is no separate approval step, the `payments.refund` permission decides.
- `tenant_counters` was added for gapless receipt numbers.

### Maintenance

| Table                     | Scope | Key columns                                                                                                                          |
| ------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `maintenance_requests`    | T     | `asset_id`, `reported_by`, `priority`, `status`, `description`                                                                       |
| `maintenance_work_orders` | T     | `request_id NULL`, `asset_id`, `assigned_to`, `type` (CORRECTIVE, PREVENTIVE), `scheduled_for`, `started_at`, `completed_at`, `cost` |
| `maintenance_schedules`   | T     | `product_id` or `asset_id`, `interval`, `next_due_at`                                                                                |

Opening a work order inserts a `BLOCK` allocation for the downtime window, so the same exclusion constraint keeps a unit under maintenance from being booked.

### Notifications

`notification_templates` (T, nullable tenant for platform defaults), `notifications` (T), `notification_logs` (T: channel, attempt, status, provider response), `notification_preferences` (T).

### AI

`ai_conversations`, `ai_messages` (role, intent, confidence, provider), `ai_feedback`, `ai_recommendations` — all T.

### Documents

Built in Phase 7.

| Table                | Scope | Key columns                                                                                                                                                                                                                                    |
| -------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `documents`          | T     | `kind` (CONTRACT, INSPECTION_PHOTO, BOOKING_ATTACHMENT, CUSTOMER_DOCUMENT), `status` (PENDING, READY), `storage_key UNIQUE`, `file_name`, `mime_type`, `size_bytes`, `checksum`, exactly one of `booking_id` / `customer_id`, `uploaded_by_id` |
| `document_downloads` | T     | `document_id`, `user_id`, `ip_address`, `created_at` — one row per link handed out                                                                                                                                                             |
| `document_templates` | T     | `type`, `name`, `version` (unique per tenant and type), `body`, `is_active` (one active per type, by partial unique index)                                                                                                                     |
| `customer_documents` | T     | `customer_id`, `document_id`, `type`, `label`, `reference_hint` (≤ 8 characters), `expires_on`, `verified_at`, `verified_by_id`                                                                                                                |

There is no `visibility` column: every document is private. The bytes live in object storage; see `docs/modules/rentals.md`.

### Audit

`audit_logs` (T, nullable tenant for platform actions: `actor_id`, `action`, `entity_type`, `entity_id`, `before jsonb`, `after jsonb`, `ip`, `request_id`), `security_events` (P), `outbox_events` (T: transactional outbox).

### Public site and customer portal

Built in Phase 9 (migration `20261209130000_storefront`).

| Table                | Scope | Key columns                                                                                                                                                                                                                                        |
| -------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `store_images`       | T     | `kind` (LOGO, BANNER, PRODUCT), `product_id` (set exactly when the kind is PRODUCT), `status` (PENDING, READY), `storage_key UNIQUE`, `file_name`, `mime_type` (png, jpeg, webp), `size_bytes` (≤ 5 MB), `alt_text`, `sort_order`, `created_by_id` |
| `tenant_domains`     | T     | `domain UNIQUE` across all tenants (lower-case host name, checked by format), `verification_token`, `verified_at`, `last_checked_at`, `last_check_error`                                                                                           |
| `customer_addresses` | T     | `customer_id`, `label`, `address_line`, `city`, `province`, `postal_code`, `country`, `is_default` (one default per customer, by partial unique index)                                                                                             |
| `customer_requests`  | T     | `customer_id`, `booking_id NULL`, `type` (CANCELLATION, RESCHEDULE, EXTENSION, SUPPORT), `status` (OPEN, RESOLVED, DECLINED, WITHDRAWN), `message`, `requested_starts_at`, `requested_ends_at`, `response`, `handled_by_id`, `handled_at`          |

Also on `business_settings`: `storefront_enabled` (default false), `storefront_tagline`, `storefront_about`, `online_booking_enabled` (default true), `online_hold_minutes` (default 1440, checked 15 to 10080), `payment_instructions`.

- Every request type except SUPPORT must name a booking; a requested period must end after it starts; an answered request has the time it was handled (all by `CHECK`).
- One open request of each type per booking: `UNIQUE (tenant_id, booking_id, type) WHERE status = 'OPEN'`.
- `tenant_domains` is read without a tenant only to resolve a host name to a business, with the platform connection, and only for verified domains.
- All four tables have forced row-level security and the `tenant_isolation` policy.

## 4. Indexing strategy

- Every foreign key has a supporting index, leading with `tenant_id`.
- List screens: `(tenant_id, status, created_at DESC)` on bookings, rentals, payments.
- Calendars: GiST on `booking_allocations.period` (provided by the exclusion constraints) plus `(tenant_id, starts_at)` on bookings.
- Search: `pg_trgm` GIN on customer name/email/phone, product name/SKU, asset tag/serial.
- Partial indexes for hot subsets, for example overdue rentals: `WHERE status = 'CHECKED_OUT'`.
- `jsonb` attribute filters: GIN on `rental_products.attributes` and `assets.attributes`.

## 5. Migration approach

- `prisma migrate dev` in development, `prisma migrate deploy` everywhere else.
- Raw SQL blocks live in the same migration as the tables they modify.
- A `db:verify` script asserts that every table with a `tenant_id` column has RLS enabled and forced, and that the exclusion constraints exist. It runs in CI after migrations.
- Seeds (`prisma/seed.ts`) create permissions, system roles, plans, and a demo tenant. Seed data is for development and testing only.
