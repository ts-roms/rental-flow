-- Records of what happened are written once. The application never changes or
-- removes them, so the database no longer lets it: a bug or an injected query
-- running as the application cannot rewrite history.
--
-- Rows still go when their parent is removed by a cascade, which runs as the
-- table owner, not as these roles.

-- Histories and receipts: no changes, no removal.
REVOKE UPDATE, DELETE ON
  "booking_status_history",
  "inventory_movements",
  "payment_allocations",
  "receipts",
  "document_downloads",
  "rental_extensions",
  "asset_conditions"
FROM rentflow_app, rentflow_platform;

-- Payments, refunds and rental charges change state (pending, paid, voided)
-- but are never removed.
REVOKE DELETE ON "payments", "refunds", "rental_charges" FROM rentflow_app, rentflow_platform;
