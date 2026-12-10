# Entity-relationship diagrams

One diagram per domain, drawn from `packages/database/prisma/schema.prisma` as it is on 2026-12-10. Each shows keys and the few columns that define a table, not every column. The full column lists, constraints, triggers and grants are in the [database schema](database-schema.md).

Reading the diagrams:

- Every table marked tenant-owned in the schema document has `tenant_id` and is under forced row-level security. It is drawn here only where it helps.
- A line between two tenant-owned tables is a composite foreign key on `(tenant_id, id)` unless the schema document lists it as an exception.
- A table that belongs to another domain appears as a bare name. Its columns are in its own diagram.
- `PK` primary key, `FK` foreign key, `UK` unique (on its own or with `tenant_id`).

## Identity and SaaS

```mermaid
erDiagram
  users ||--o{ tenant_memberships : "belongs to businesses through"
  tenants ||--o{ tenant_memberships : has
  tenants ||--o{ roles : has
  roles ||--o{ role_permissions : grants
  permissions ||--o{ role_permissions : "granted by"
  tenant_memberships ||--o{ user_roles : holds
  roles ||--o{ user_roles : "assigned as"
  tenant_memberships ||--o{ membership_branches : "restricted to"
  branches ||--o{ membership_branches : limits
  tenants ||--o{ user_invitations : sends
  roles ||--o{ user_invitations : offers
  users ||--o{ sessions : "signs in as"
  tenants |o--o{ sessions : "acted in by"
  sessions ||--o{ refresh_tokens : rotates
  users ||--o{ verification_tokens : receives
  tenants ||--|| subscriptions : has
  subscription_plans ||--o{ subscriptions : "chosen by"
  subscriptions ||--o{ invoices : bills
  invoices ||--o{ invoice_lines : contains
  invoices ||--o{ subscription_payments : "paid by"

  users {
    uuid id PK
    citext email UK
    text password_hash
    enum status
    boolean is_platform_admin
    timestamptz locked_until
  }
  tenants {
    uuid id PK
    citext slug UK
    enum status
    text currency
    text timezone
  }
  tenant_memberships {
    uuid id PK
    uuid tenant_id FK
    uuid user_id FK
    enum status
  }
  roles {
    uuid id PK
    uuid tenant_id FK
    text key UK
    boolean is_system
  }
  permissions {
    uuid id PK
    text key UK
  }
  role_permissions {
    uuid role_id PK
    uuid permission_id PK
  }
  user_roles {
    uuid id PK
    uuid membership_id FK
    uuid role_id FK
  }
  membership_branches {
    uuid membership_id PK
    uuid branch_id PK
  }
  user_invitations {
    uuid id PK
    citext email
    uuid role_id FK
    text token_hash UK
    timestamptz expires_at
  }
  sessions {
    uuid id PK
    uuid user_id FK
    uuid tenant_id FK
    timestamptz expires_at
    timestamptz revoked_at
  }
  refresh_tokens {
    uuid id PK
    uuid session_id FK
    text token_hash UK
    timestamptz used_at
  }
  verification_tokens {
    uuid id PK
    uuid user_id FK
    enum purpose
    text token_hash UK
  }
  subscription_plans {
    uuid id PK
    text key UK
    numeric monthly_price
    int max_users
    jsonb features
  }
  subscriptions {
    uuid id PK
    uuid tenant_id UK
    uuid plan_id FK
    enum status
    timestamptz current_period_end
  }
  invoices {
    uuid id PK
    text number UK
    enum status
    numeric total
  }
  invoice_lines {
    uuid id PK
    uuid invoice_id FK
    numeric amount
  }
  subscription_payments {
    uuid id PK
    uuid invoice_id FK
    numeric amount
    text idempotency_key UK
  }
```

`platform_settings` (key and value) and `login_history` (one row per sign-in attempt, no foreign keys) stand alone.

## Organisation and customers

```mermaid
erDiagram
  tenants ||--o{ branches : has
  tenants ||--|| business_settings : "configured by"
  tenants ||--o{ holidays : observes
  branches |o--o{ holidays : "specific to"
  tenants ||--o{ tenant_domains : "is reached at"
  tenants ||--o{ customers : serves
  users |o--o{ customers : "signs in as"
  customers ||--o{ customer_addresses : has
  customers ||--o{ customer_documents : "has on file"
  documents ||--|| customer_documents : "is the file of"
  customers ||--o{ customer_requests : makes
  bookings |o--o{ customer_requests : about

  branches {
    uuid id PK
    text code UK
    enum status
    boolean is_default
    text timezone
  }
  business_settings {
    uuid tenant_id PK
    numeric tax_rate
    boolean tax_inclusive
    enum handover_payment
    boolean storefront_enabled
    boolean online_booking_enabled
  }
  holidays {
    uuid id PK
    uuid branch_id FK
    date date
  }
  tenant_domains {
    uuid id PK
    citext domain UK
    text verification_token
    timestamptz verified_at
  }
  customers {
    uuid id PK
    uuid user_id FK
    citext email UK
    enum type
    enum status
    text group_tag
  }
  customer_addresses {
    uuid id PK
    uuid customer_id FK
    boolean is_default
  }
  customer_documents {
    uuid id PK
    uuid customer_id FK
    uuid document_id FK
    enum type
    date expires_on
    timestamptz verified_at
  }
  customer_requests {
    uuid id PK
    uuid customer_id FK
    uuid booking_id FK
    enum type
    enum status
  }
```

## Catalogue and inventory

```mermaid
erDiagram
  rental_categories |o--o{ rental_categories : "parent of"
  rental_categories ||--o{ category_attributes : defines
  rental_categories ||--o{ rental_products : groups
  rental_products ||--o{ product_variants : has
  rental_products ||--o{ product_links : "links from"
  rental_products ||--o{ store_images : "pictured by"
  rental_products ||--o{ assets : "stocked as units"
  rental_products ||--o{ inventory_balances : "stocked as counts"
  rental_products ||--o{ bookable_resources : "stocked as resources"
  product_variants |o--o{ assets : "variant of"
  product_variants |o--o{ inventory_balances : "variant of"
  branches ||--o{ assets : holds
  branches ||--o{ inventory_balances : holds
  branches ||--o{ bookable_resources : holds
  assets ||--o{ asset_conditions : "condition history"
  assets |o--o{ inventory_movements : "moved in"
  rental_products ||--o{ inventory_movements : "moved in"
  bookable_resources ||--o{ resource_schedules : "open during"

  rental_categories {
    uuid id PK
    uuid parent_id FK
    text slug UK
    enum inventory_model
    jsonb settings
  }
  category_attributes {
    uuid id PK
    uuid category_id FK
    text key UK
    enum data_type
    enum scope
    boolean is_required
  }
  rental_products {
    uuid id PK
    uuid category_id FK
    text slug UK
    text sku UK
    enum inventory_model
    jsonb attributes
    enum status
  }
  product_variants {
    uuid id PK
    uuid product_id FK
    text name
    text sku UK
  }
  product_links {
    uuid id PK
    uuid product_id FK
    uuid linked_product_id FK
    enum type
    int quantity
  }
  store_images {
    uuid id PK
    enum kind
    uuid product_id FK
    text storage_key UK
    enum status
  }
  assets {
    uuid id PK
    uuid product_id FK
    uuid branch_id FK
    text asset_tag UK
    enum condition
    enum operational_status
    jsonb attributes
  }
  asset_conditions {
    uuid id PK
    uuid asset_id FK
    enum condition
    timestamptz recorded_at
  }
  inventory_balances {
    uuid id PK
    uuid product_id FK
    uuid variant_id FK
    uuid branch_id FK
    int quantity_total
    int quantity_unavailable
  }
  inventory_movements {
    uuid id PK
    enum type
    uuid product_id FK
    uuid asset_id FK
    int quantity_delta
    uuid transfer_id
  }
  bookable_resources {
    uuid id PK
    uuid product_id FK
    uuid branch_id FK
    text code UK
    int capacity
    enum status
  }
  resource_schedules {
    uuid id PK
    uuid resource_id FK
    int day_of_week
    int opens_minute
    int closes_minute
    int slot_minutes
  }
```

`store_images` also holds the logo and banner of a business, which have no product.

## Pricing

```mermaid
erDiagram
  rental_products ||--o{ rental_rates : "priced by"
  product_variants |o--o{ rental_rates : "specific to"
  branches |o--o{ rental_rates : "specific to"
  rental_categories |o--o{ pricing_rules : "scoped to"
  rental_products |o--o{ pricing_rules : "scoped to"
  branches |o--o{ pricing_rules : "scoped to"
  rental_categories |o--o{ add_ons : "offered with"
  rental_products |o--o{ add_ons : "offered with"
  rental_categories |o--o{ rental_rule_sets : "overrides for"
  rental_products |o--o{ rental_rule_sets : "overrides for"
  rental_categories |o--o{ blackout_dates : "closes"
  rental_products |o--o{ blackout_dates : "closes"
  branches |o--o{ blackout_dates : "closes"

  rental_rates {
    uuid id PK
    uuid product_id FK
    uuid variant_id FK
    uuid branch_id FK
    enum unit
    numeric amount
    jsonb tiers
  }
  pricing_rules {
    uuid id PK
    enum type
    jsonb conditions
    numeric adjustment_percent
    int priority
    boolean is_active
  }
  add_ons {
    uuid id PK
    text name UK
    enum pricing_type
    numeric amount
    boolean is_mandatory
  }
  discounts {
    uuid id PK
    text code UK
    enum type
    numeric value
    int max_uses
    int used_count
  }
  rental_rule_sets {
    uuid id PK
    uuid category_id FK
    uuid product_id FK
    int min_duration_minutes
    enum deposit_type
    numeric late_fee_amount
    jsonb cancellation_tiers
  }
  blackout_dates {
    uuid id PK
    date start_date
    date end_date
  }
```

`discounts` belongs to the business only. A booking stores the id and code of the discount it used, without a foreign key.

## Bookings

```mermaid
erDiagram
  customers ||--o{ bookings : makes
  branches ||--o{ bookings : "served at"
  bookings ||--|{ booking_items : contains
  rental_products ||--o{ booking_items : "booked as"
  booking_items |o--o{ booking_allocations : "sets aside"
  assets |o--o{ booking_allocations : "allocated in"
  bookable_resources |o--o{ booking_allocations : "allocated in"
  inventory_balances |o--o{ booking_allocations : "allocated from"
  bookings ||--o{ booking_status_history : "changes recorded in"
  bookings ||--o{ booking_notes : "annotated by"

  bookings {
    uuid id PK
    text reference UK
    uuid customer_id FK
    uuid branch_id FK
    enum channel
    enum status
    timestamptz starts_at
    timestamptz ends_at
    numeric total_amount
    numeric deposit_amount
    timestamptz hold_expires_at
    uuid recurrence_id
  }
  booking_items {
    uuid id PK
    uuid booking_id FK
    uuid product_id FK
    uuid variant_id FK
    int quantity
    numeric total_amount
    jsonb pricing_snapshot
  }
  booking_allocations {
    uuid id PK
    uuid booking_item_id FK
    enum kind
    uuid asset_id FK
    uuid resource_id FK
    uuid balance_id FK
    int quantity
    timestamptz starts_at
    timestamptz ends_at
    boolean active
  }
  booking_status_history {
    uuid id PK
    uuid booking_id FK
    enum from_status
    enum to_status
    uuid actor_id
  }
  booking_notes {
    uuid id PK
    uuid booking_id FK
    text body
  }
```

An allocation of kind `BLOCK` (blocked time or maintenance) has no booking item. The two exclusion constraints that prevent double booking are on `booking_allocations`.

## Rentals and inspections

```mermaid
erDiagram
  bookings ||--o| rental_transactions : "handed over as"
  rental_transactions ||--|{ rental_items : "takes out"
  booking_items ||--o{ rental_items : fulfils
  assets |o--o{ rental_items : "goes out in"
  bookable_resources |o--o{ rental_items : "used in"
  inventory_balances |o--o{ rental_items : "drawn from"
  rental_transactions ||--o{ rental_extensions : "extended by"
  rental_transactions ||--o{ rental_charges : incurs
  bookings ||--o{ rental_contracts : "agreed in"
  document_templates ||--o{ rental_contracts : "worded by"
  documents ||--|| rental_contracts : "is the PDF of"
  rental_transactions ||--o{ inspections : "inspected in"
  rental_items ||--o{ inspections : "subject of"
  inspections ||--o{ inspection_items : "checklist of"
  inspections ||--o{ inspection_photos : "shown by"
  documents ||--|| inspection_photos : "is the file of"
  inspections ||--o{ damage_reports : finds
  rental_charges |o--o| damage_reports : "charged as"

  rental_transactions {
    uuid id PK
    uuid booking_id UK
    enum status
    timestamptz checked_out_at
    timestamptz due_at
    timestamptz returned_at
    boolean without_contract
  }
  rental_items {
    uuid id PK
    uuid rental_id FK
    uuid booking_item_id FK
    uuid asset_id FK
    int quantity
    int quantity_damaged
    int quantity_missing
    jsonb out_readings
    jsonb in_readings
  }
  rental_extensions {
    uuid id PK
    uuid rental_id FK
    timestamptz new_due_at
    numeric price_delta
  }
  rental_charges {
    uuid id PK
    uuid rental_id FK
    enum type
    numeric amount
    enum status
  }
  rental_contracts {
    uuid id PK
    uuid booking_id FK
    text number UK
    uuid template_id FK
    uuid document_id FK
    enum status
    timestamptz acknowledged_at
  }
  inspections {
    uuid id PK
    uuid rental_id FK
    uuid rental_item_id FK
    enum type
    enum condition
  }
  inspection_items {
    uuid id PK
    uuid inspection_id FK
    text label
    enum result
  }
  inspection_photos {
    uuid id PK
    uuid inspection_id FK
    uuid document_id FK
  }
  damage_reports {
    uuid id PK
    uuid inspection_id FK
    uuid asset_id FK
    enum severity
    numeric estimated_cost
    uuid charge_id FK
    enum status
  }
```

## Financial

```mermaid
erDiagram
  bookings ||--o{ payments : "paid by"
  customers ||--o{ payments : pays
  payments ||--|{ payment_allocations : "applied as"
  rental_charges |o--o{ payment_allocations : "paid by"
  bookings ||--o{ deposit_movements : "deposit history"
  payments |o--o| deposit_movements : collects
  refunds |o--o| deposit_movements : returns
  rental_charges |o--o{ deposit_movements : "deducted for"
  bookings ||--o{ refunds : "refunded in"
  payments |o--o{ refunds : "refunded from"
  payments ||--o| receipts : "acknowledged by"
  documents ||--|| receipts : "is the PDF of"
  ledger_accounts ||--o{ financial_ledger : "posted to"

  payments {
    uuid id PK
    uuid booking_id FK
    enum method
    text provider
    text provider_ref UK
    numeric amount
    enum status
    timestamptz received_at
  }
  payment_allocations {
    uuid id PK
    uuid payment_id FK
    enum target_type
    uuid charge_id FK
    numeric amount
  }
  deposit_movements {
    uuid id PK
    uuid booking_id FK
    enum type
    numeric amount
    uuid payment_id FK
    uuid refund_id FK
    uuid charge_id FK
  }
  refunds {
    uuid id PK
    uuid booking_id FK
    uuid payment_id FK
    enum target_type
    numeric amount
    enum status
  }
  receipts {
    uuid id PK
    uuid payment_id UK
    text number UK
    uuid document_id FK
  }
  ledger_accounts {
    uuid id PK
    text code UK
    enum type
  }
  financial_ledger {
    uuid id PK
    uuid entry_id
    uuid account_id FK
    numeric debit
    numeric credit
    text source_type
    uuid source_id
    uuid booking_id
  }
  tenant_counters {
    uuid tenant_id PK
    text name PK
    int value
  }
  idempotency_keys {
    uuid tenant_id PK
    text key PK
    text scope
    text request_hash
    timestamptz expires_at
  }
  webhook_events {
    uuid id PK
    text provider UK
    text event_id UK
    uuid tenant_id
    text outcome
  }
```

`financial_ledger.source_id`, `booking_id` and `branch_id` are plain ids without foreign keys. `webhook_events` is platform-level and has no foreign key to `tenants`.

## Maintenance

```mermaid
erDiagram
  assets |o--o{ maintenance_requests : "reported for"
  bookable_resources |o--o{ maintenance_requests : "reported for"
  damage_reports |o--o{ maintenance_requests : raises
  maintenance_requests |o--o{ maintenance_work_orders : "answered by"
  maintenance_schedules |o--o{ maintenance_work_orders : raises
  assets |o--o{ maintenance_work_orders : "worked on in"
  bookable_resources |o--o{ maintenance_work_orders : "worked on in"
  booking_allocations |o--o| maintenance_work_orders : "blocks time for"
  maintenance_work_orders ||--o{ maintenance_costs : costs
  maintenance_work_orders ||--o{ maintenance_photos : "shown by"
  documents ||--|| maintenance_photos : "is the file of"
  assets |o--o{ maintenance_schedules : "serviced by"
  bookable_resources |o--o{ maintenance_schedules : "serviced by"

  maintenance_requests {
    uuid id PK
    text number UK
    uuid asset_id FK
    uuid resource_id FK
    enum source
    enum priority
    enum status
  }
  maintenance_work_orders {
    uuid id PK
    text number UK
    uuid request_id FK
    uuid schedule_id FK
    enum type
    enum status
    boolean out_of_service
    timestamptz planned_start
    timestamptz planned_end
    uuid block_id FK
    enum outcome
  }
  maintenance_costs {
    uuid id PK
    uuid work_order_id FK
    enum type
    numeric amount
  }
  maintenance_photos {
    uuid id PK
    uuid work_order_id FK
    uuid document_id FK
    enum stage
  }
  maintenance_schedules {
    uuid id PK
    uuid asset_id FK
    uuid resource_id FK
    int interval_days
    date next_due_on
    boolean active
  }
```

## Notifications

```mermaid
erDiagram
  tenants |o--o{ notifications : "about"
  users |o--o{ notifications : "addressed to staff"
  customers |o--o{ notifications : "addressed to customer"
  notifications ||--o{ notification_logs : "attempted in"
  tenants ||--o{ notification_templates : "words"
  tenants ||--o{ notification_preferences : "switches"
  users |o--o{ notification_preferences : "own switches"

  notifications {
    uuid id PK
    uuid tenant_id FK
    text event
    enum channel
    enum audience
    uuid user_id FK
    uuid customer_id FK
    text dedupe_key UK
    enum status
    int attempts
    timestamptz next_attempt_at
    timestamptz read_at
  }
  notification_logs {
    uuid id PK
    uuid notification_id FK
    int attempt
    boolean ok
  }
  notification_templates {
    uuid id PK
    text event UK
    enum channel UK
    text subject
    text body
  }
  notification_preferences {
    uuid id PK
    uuid user_id FK
    text event
    enum channel
    boolean enabled
  }
```

## Documents

```mermaid
erDiagram
  bookings |o--o{ documents : "files of"
  customers |o--o{ documents : "files of"
  maintenance_work_orders |o--o{ documents : "files of"
  documents ||--o{ document_downloads : "links issued for"
  tenants ||--o{ document_templates : "agreement wording"

  documents {
    uuid id PK
    enum kind
    enum status
    text storage_key UK
    text mime_type
    int size_bytes
    text checksum
    uuid booking_id FK
    uuid customer_id FK
    uuid work_order_id FK
  }
  document_downloads {
    uuid id PK
    uuid document_id FK
    uuid user_id
    text ip_address
  }
  document_templates {
    uuid id PK
    enum type
    int version UK
    boolean is_active
  }
```

A document belongs to exactly one booking, one customer or one work order (a check constraint). Agreements, receipts, customer documents, inspection photographs and maintenance photographs each point at their `documents` row; those links are in the diagrams of their own domains.

## Assistant

```mermaid
erDiagram
  users ||--o{ ai_conversations : owns
  ai_conversations ||--o{ ai_messages : contains
  ai_messages ||--o{ ai_feedback : "rated by"
  tenants ||--o{ ai_recommendations : "suggested to"

  ai_conversations {
    uuid id PK
    uuid user_id FK
    text title
  }
  ai_messages {
    uuid id PK
    uuid conversation_id FK
    enum role
    text intent
    numeric confidence
    text provider
  }
  ai_feedback {
    uuid id PK
    uuid message_id FK
    uuid user_id
    enum rating
  }
  ai_recommendations {
    uuid id PK
    text kind
    text permission
    text dedupe_key UK
    enum status
  }
```

## Audit

```mermaid
erDiagram
  audit_logs {
    uuid id PK
    uuid tenant_id
    uuid actor_user_id
    text action
    text entity_type
    uuid entity_id
    jsonb metadata
    text request_id
  }
  security_events {
    uuid id PK
    text type
    uuid user_id
    uuid tenant_id
    text ip
    jsonb metadata
  }
  login_history {
    uuid id PK
    uuid user_id
    citext email
    boolean succeeded
    text reason
  }
```

These three tables have no foreign keys on purpose: an entry must outlive the user, business or record it describes. All three are append-only for every database role.
