# Tenant isolation

How RentFlow keeps one business from seeing or changing another's data, and how that is tested.

## Where the tenant comes from

The tenant of a request is read from the session row in the database, which was set at sign-in or by `POST /auth/switch-tenant` after a membership check. It is never read from a header, query string, body, or the access token. A client that sends `X-Tenant-Id` or `?tenantId=` is ignored.

On every authenticated request `PrincipalService` re-reads the session and checks that:

- the session is not revoked or expired and the user is active;
- the user's membership in the session's tenant is `ACTIVE`;
- the tenant is `ACTIVE`.

If the membership or tenant is not active, the request continues with no tenant and no permissions. Suspending or removing a member therefore takes effect on their next request.

## Two layers

1. **Application.** Business code reaches tenant tables only through `TenantDb.run()`. It opens a transaction and runs `set_config('app.tenant_id', <tenant>, true)`, which lasts only for that transaction. Repositories also filter by `tenantId` in every query.
2. **Database.** Every table with a `tenant_id` column has row-level security enabled and forced, with one policy for all commands: `tenant_id = app_current_tenant_id()`. The policy is both the read filter and the write check, so a row cannot be read from, written into, or moved to another tenant. With no tenant set, the function returns NULL and no row matches.

The API connects as `rentflow_app`, which is not the table owner, is not a superuser, and does not have `BYPASSRLS`.

## The platform connection

`PlatformPrismaService` connects as `rentflow_platform`, which bypasses row-level security. It is used only for identity work that has no single tenant: users, sessions, tokens, sign-in, registration, and looking up an invitation by its token. Business modules must not inject it.

## What the runtime role cannot do at all

| Object                                                                                  | `rentflow_app` access                            |
| --------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `sessions`, `refresh_tokens`, `verification_tokens`, `login_history`, `security_events` | None                                             |
| `users`                                                                                 | Those four fields, connected people only         |
| `permissions`, `tenants`                                                                | Read only (`tenants` through RLS: own row)       |
| `audit_logs`                                                                            | Read and insert through RLS; no update or delete |

`audit_logs`, `login_history`, and `security_events` also have a trigger that refuses `UPDATE` and `DELETE` for every role.

## Composite foreign keys

`role_permissions`, `user_roles`, and `user_invitations` reference `roles` and `tenant_memberships` by `(tenant_id, id)`. A row cannot point at a role or membership of another tenant even through the platform connection.

Every catalogue and inventory table does the same: products reference categories, and assets, stock balances, movements, and resources reference products, variants, and branches, always by `(tenant_id, id)`. Stock rows reference a variant by `(tenant_id, product_id, id)`, so a variant of a different product is also impossible.

## Branch restriction

Inside a tenant, a member may be restricted to some branches. Inventory queries add that restriction in the application (`branchScope`), and a record in another branch answers `404`. This is an authorization rule, not row-level security: the database does not know about it.

Pricing follows the same idea from the other side. Pricing is readable by anyone with `pricing.read`, but a restricted member can change only pricing rules and blackouts that belong to one of their branches. Anything that applies to every branch (rates, add-ons, discount codes, rule sets, and rules or blackouts with no branch) answers `403`, and a quote for a branch outside their reach is refused.

## Tests

`apps/api/test/tenant-isolation.integration.spec.ts` runs against real PostgreSQL:

- through the API: lists contain only the caller's rows; another tenant's IDs answer `404`; another tenant's role cannot be used; switching into a foreign tenant is refused; client-supplied tenant IDs are ignored;
- directly as `rentflow_app`: no tenant set returns zero rows from every tenant table; a query asking for another tenant returns nothing; inserts into, updates of, and moves to another tenant fail; the setting does not leak to the next transaction; identity tables are unreadable;
- a schema check: every table with a `tenant_id` column must have forced row-level security with an all-commands policy, or be unreadable by `rentflow_app`. A new table that forgets this fails the test.

## Known limits

- `rentflow_app` can read `id`, `email`, names and `status` of users, but only of people connected to the current business: its members, its customers with accounts, and anyone who appears as an audit actor in it (policy `users_within_tenant`, migration `20261210160000_users_visible_within_tenant`). With no tenant set it sees no user. The policy is enabled, not forced; the platform role bypasses it. Tested by "sees only the people connected to the current business" in `apps/api/test/tenant-isolation.integration.spec.ts`.
- Background jobs will call `TenantDb.runAs(tenantId, …)`; the caller is responsible for where that ID came from. No tenant job exists yet.

## Customers and bookings (Phase 6)

`customers`, `bookings`, `booking_items`, `booking_allocations`, `booking_status_history` and `booking_notes` all have forced row-level security and composite foreign keys, so a booking cannot point at another business's customer, product, asset, resource or stock even if its own `tenant_id` is right.

A booking request names a customer, branch, products, units and add-ons by id. Each is looked up inside the caller's business; an id from another business is reported as a validation error on that field, exactly as an id that does not exist. Pricing uses the customer group stored on the customer, never a value from the request.

The hold-expiry job is the one place that acts across businesses: the worker runs it with the platform role, in a single statement that only moves expired pending bookings to `EXPIRED` and releases their own allocations. The API runs the same statement limited to the current business.

Tested in `apps/api/test/bookings.integration.spec.ts` ("never lets one business see or use another's customers and bookings"), including a direct check that the runtime database role cannot count another business's rows in any of the tables.

## Rentals, agreements, and files (Phase 7)

The thirteen tables added in Phase 7 (`documents`, `document_downloads`, `document_templates`, `customer_documents`, `rental_transactions`, `rental_items`, `rental_extensions`, `rental_charges`, `rental_contracts`, `inspections`, `inspection_items`, `inspection_photos`, `damage_reports`) have forced row-level security and composite foreign keys.

Object storage is outside the database, so it has its own rules:

- The bucket is private. The API hands out links signed for one object, for a short time, only after checking the caller's business, permissions and branches. Every download link issued is recorded.
- Object keys are generated by the server and start with the tenant's id. Nothing a client sends is used in a key, so a client cannot aim an upload or a download at another business's object.
- A photograph or customer file named in a request must belong to the same business _and_ to the same booking or customer; another business's file id is reported as a validation error on that field.

Tested in `apps/api/test/rentals.integration.spec.ts` ("isolates rentals, agreements, and files between businesses"), including a direct row-level-security check on eight of the new tables and an attempt to attach another business's photograph.

## Payments and the ledger (Phase 8)

The nine tenant tables added in Phase 8 (`payments`, `payment_allocations`, `deposit_movements`, `refunds`, `ledger_accounts`, `financial_ledger`, `receipts`, `tenant_counters`, `idempotency_keys`) have forced row-level security and composite foreign keys. Idempotency keys are unique per business, so one business's key means nothing to another.

`webhook_events` is platform-scoped: a gateway notification arrives with no session and before its business is known. The tenant runtime role has no rights on the table. The handler verifies the signature first, finds the business from the payment the event names (by `provider`, `provider_ref`), then does the work inside that business's tenant transaction. Nothing in the notification's body is used to choose a business.

History is protected for every role, including the one that bypasses row-level security: ledger lines, deposit movements and payment allocations cannot be updated or deleted, and a payment or refund that has reached a final state cannot be changed.

Tested in `apps/api/test/payments.integration.spec.ts` ("keeps each business to its own money, and the books unchangeable", "keeps a member to their branches"), including a direct row-level-security check on eight of the new tables and attempts to edit and delete history with the platform connection.

## Public site and customer portal (Phase 9)

The four tenant tables added in Phase 9 (`store_images`, `tenant_domains`, `customer_addresses`, `customer_requests`) have forced row-level security and composite foreign keys.

This phase adds the first requests that reach tenant data without a staff session, so the rules are spelled out:

- **Which business** comes from the address in the path, resolved once by `StoreAccess.resolve`, and only for an active business whose site is switched on. No id, header or body field chooses the business. Work then runs in that business's tenant transaction, under row-level security, as an actor holding no permissions.
- **Which customer** comes from the session: the customer record whose `user_id` is the signed-in user, in that business. Portal code filters every read and write by that customer id before calling shared services. Someone else's booking, payment, document or request is answered `404`, the same as one that does not exist; a signed-in person with no record at the business gets `403 CUSTOMER_PROFILE_REQUIRED` for everything.
- **A record is not handed over on the strength of a typed email address.** A customer record the business already holds is linked to an account only after the account has confirmed that address.
- A customer session has no business and no permissions: every staff endpoint answers `403`.
- Public responses are built field by field for visitors. Unit tags, stock totals, staff names, other customers and internal notes are not in them.
- Pictures are served by a redirect to a short-lived signed link, after checking that the picture is published and belongs to the business in the path. Customers download only agreements and receipts attached to their own bookings, and each link is recorded.
- A custom domain resolves to a business only while its DNS record proves control, the site is on, and the plan includes the feature. A domain can belong to one business.

Tested in `apps/api/test/storefront.integration.spec.ts` ("a customer sees only their own records", "never shows one business's products on another's site", "hands over a record the business already holds only to the proven owner of its email", "belongs to one business"). The schema check in the tenant-isolation suite covers the new tables.

## The one way records are deleted

Financial and audit history is append-only for every business, with one exception that the database itself controls: a business removed after an unpaid trial (see "Removal after 30 days archived" in `docs/modules/saas.md`). The exception is keyed to a row in `tenant_purges` that no runtime role can write, so a compromised application role cannot use it to erase another business's history.
