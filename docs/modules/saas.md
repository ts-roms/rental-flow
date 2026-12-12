# SaaS administration and subscriptions

Phase 3. How RentFlow bills the businesses that use it, limits what each may use, and lets platform administrators manage them.

On a customer's own server (`DEPLOYMENT_MODE=onprem`) none of the billing below applies: a licence file decides features, limits and read-only state through the same checks. See [Deployment mode and licensing](licensing.md).

## Who can do what

| Actor                                              | Reaches                                                     | Guard                                                                            |
| -------------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Platform administrator (`users.is_platform_admin`) | `/api/v1/platform/*`, web `/admin`                          | `@PlatformAdminOnly()` on the controller class. Tenant permissions do not apply. |
| Business member                                    | `/api/v1/business`, `/branches`, `/billing`, web `/app/...` | `@RequirePermissions(...)`: `settings.*`, `branches.*`, `billing.*`.             |

There is no HTTP route that creates a platform administrator. The first one comes from the server:

```
PLATFORM_ADMIN_EMAIL=… PLATFORM_ADMIN_PASSWORD=… pnpm --filter @rentflow/api platform-admin
```

It creates the user, or promotes an existing user (no password needed in that case). Both write an audit entry.

## Plans are data

`subscription_plans` holds every plan: prices (monthly, annual; `NULL` means priced by agreement), trial days, limits (`NULL` means unlimited), and a list of feature keys. `pnpm db:seed` creates Starter ₱999, Basic ₱1,999, Professional ₱3,999, and Enterprise (custom) **only if they do not exist**; after that an administrator owns them and the seed never overwrites them.

Nothing about a plan is written in the web application. It reads plans, limits, and usage from the API and displays them.

Feature keys (`packages/types/src/saas.ts`) and what each one gates in the API:

| Key                      | Gates                                                                                                                                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `custom_roles`           | Creating and editing custom roles. Changing a built-in role's permissions is open on every plan.                                                                         |
| `audit_log`              | Reading the audit log.                                                                                                                                                   |
| `ai_assistant`           | The assistant.                                                                                                                                                           |
| `voice_transcription`    | Recorded voice questions, turned into text by an outside speech service (needs `ai_assistant` too).                                                                      |
| `advanced_reports`       | The advanced reports.                                                                                                                                                    |
| `custom_domain`          | Adding and checking custom domains.                                                                                                                                      |
| `maintenance`            | Every `/maintenance` endpoint.                                                                                                                                           |
| `public_site`            | The public site and customer portal as a whole: without it the address answers 404, and its settings and pictures cannot be changed. Enterprise only by default.         |
| `online_booking`         | Booking through the public site and portal. The catalogue, prices and availability stay visible.                                                                         |
| `pricing_rules`          | Creating and changing pricing rules and discount codes, and applying them when a price is worked out. Rates, add-ons, rental rules and blackout dates are on every plan. |
| `notification_templates` | Saving and previewing a business's own notification wording, and sending with it.                                                                                        |
| `api_access`             | Reserved; gates nothing yet.                                                                                                                                             |

A feature is checked by `@RequireFeature` in the guard, or where the work is done (the quote service, `notify`, the store's `canBook`). When a plan stops including a feature, the records made with it are kept and can still be read and removed, but are not used.

Initial plans: Starter has no features; Basic has custom roles, audit log, online booking and pricing rules; Professional adds the assistant, advanced reports, maintenance and notification wording; Enterprise has everything, and is the only one with the public site.

## Enforcement (all in the API)

| Rule                                      | Where                                                                                | Response                    |
| ----------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------- |
| User limit: members + pending invitations | `EntitlementsService.assertCanAddUser`, on invitation create                         | 409 `PLAN_LIMIT_REACHED`    |
| Branch limit: active branches             | `assertCanAddBranch`, on create and reactivate                                       | 409 `PLAN_LIMIT_REACHED`    |
| Feature not in plan                       | `@RequireFeature(key)` in `AuthGuard`                                                | 403 `FEATURE_NOT_IN_PLAN`   |
| Subscription cancelled or expired         | `AuthGuard`, every state-changing tenant route unless `@AllowInactiveSubscription()` | 402 `SUBSCRIPTION_INACTIVE` |
| Business pending, suspended, or archived  | `PrincipalService`: the session has no tenant                                        | 403 `NO_TENANT_CONTEXT`     |

Limit checks take a transaction-scoped advisory lock per tenant (`lockEntitlements`), so simultaneous requests cannot both take the last slot. Plan changes take the same lock.

A pending invitation holds a seat. Accepting it therefore never needs a new check.

Storage and bookings-per-month limits are stored and shown but not enforced yet: nothing consumes them until Phases 6 and 7. `tenant_usage` is not a table; users and branches are counted from the records themselves.

## Subscription lifecycle

States: `TRIALING`, `ACTIVE`, `PAST_DUE` (still usable), `CANCELLED`, `EXPIRED` (read-only).

Registration creates a trial on the platform's default plan, a default branch (`MAIN`), and a settings row, in the same transaction as the tenant. With "require approval" on, the tenant starts `PENDING` and its trial restarts when approved.

`runBillingCycle` (`packages/database/src/saas/cycle.ts`) is the only thing that moves a subscription with time. The worker runs it hourly on the `billing` queue; an administrator can run it on demand. It is safe to repeat.

1. Period ended: if cancellation was requested → `CANCELLED`. Otherwise start the next period, apply a pending downgrade (only if usage still fits), and issue an invoice due in `invoiceDueDays`.
2. An open invoice past its due date → `PAST_DUE`.
3. Past due longer than `gracePeriodDays` → `EXPIRED`.

Owners are emailed when an invoice is issued, and when the subscription becomes past due, expires, or is cancelled.

Recording a payment that leaves no overdue invoice returns `PAST_DUE` or `EXPIRED` to `ACTIVE`.

### Plan changes by the business

| Situation                                   | Result                                                                                                                                                            |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| In trial                                    | Switches now; the trial continues; no invoice                                                                                                                     |
| Dearer plan, or same price moving to annual | Applies now: new period from today, invoice issued, unused share of what was **paid** for the old period credited; an unpaid invoice for the old period is voided |
| Cheaper plan                                | Scheduled for the period end; can be withdrawn                                                                                                                    |
| Subscription ended                          | Starts a new period now with an invoice                                                                                                                           |

| Plan priced by agreement, while **demo prices** are on | Switches now (a trial stays a trial); no invoice; an unpaid invoice for the current period is voided |

Usage must fit the target plan. Hidden and inactive plans are refused, and so are by-agreement plans (Enterprise) once demo prices are switched off; an administrator sets those directly (`PUT /platform/tenants/:id/subscription`), which issues no invoice. A business that took Enterprise during the demo keeps it when demo prices are switched off; its renewals issue no invoice, like any plan priced by agreement.

## Invoices and payments

- Amounts are `NUMERIC(12,2)`, computed once with `Prisma.Decimal`, rounded half-up. The API sends them as strings.
- A database trigger makes invoice amounts, number, and period immutable. `total = subtotal + tax` is a CHECK constraint.
- `subscription_payments` is append-only (trigger). The paid amount is always the sum of payments; it is not stored on the invoice.
- Payments are recorded by an administrator (cash or bank transfer). Each carries a client-generated `idempotencyKey` with a unique index: a retry records nothing. The invoice row is locked, so concurrent payments cannot exceed the balance. Partial payments are allowed; overpayment is refused.
- An invoice can be voided only while open and unpaid.
- Invoice numbers come from a sequence the tenant database role cannot use: `INV-<year>-<6 digits>`. Gaps are possible (a rolled-back transaction); numbers are never reused.

## Database access

Tenant code reads its own subscription, invoices, and payments through row-level security, and **cannot write** them: `rentflow_app` has no INSERT/UPDATE/DELETE on `subscription_plans`, `subscriptions`, `invoices`, `invoice_lines`, `subscription_payments`, and no access at all to `platform_settings`. On `tenants` it may update only `name`, `currency`, `timezone`.

The few changes a business makes to its own subscription (change plan, cancel, resume) run on the platform connection for the tenant of the authenticated session.

## Branches and branch restriction

A business has one default branch, which cannot be deactivated. Branch codes are unique per business. `membership_branches` restricts a member to listed branches; no rows means every branch. The restriction is in the session (`branchIds`) and already limits which branches the member sees; later phases apply it to bookings, inventory, and payments.

## Not built in this phase

- Online payment of subscription invoices (gateway adapters are Phase 8).
- Charging for extra users, branches, or storage: an administrator can grant extras, but they are not priced or invoiced.
- Credit carried forward when a proration credit exceeds the new invoice (the invoice is floored at zero).
- BIR-compliant invoice format. These invoices are internal billing records.
- Support tickets, custom domains, logo and branding upload, notification preferences, MFA.
- Multi-currency platform totals: the dashboard sums only invoices and plans in `DEFAULT_CURRENCY`.

## Business types

A plan's `maxBusinessTypes` is how many categories a business may make from a template (a business type). Sign-up takes at most one. `EntitlementsService.assertCanAddBusinessType` decides it when a template is added; categories written from scratch are never counted, and a downgrade is not refused because of types already in use.

## Demo prices

`PlatformSettings.demoPrices` (default on) labels plan prices as demonstration amounts on the pricing page and the Billing page. It changes no amount and no invoice; it is a label an administrator removes under Admin → Settings.

## When a trial ends

The billing cycle issues the first invoice at the end of a trial. On a priced plan the subscription becomes `EXPIRED` (read-only) with `trialEndsAt` left set, which marks it as an unpaid trial; paying the invoice makes it `ACTIVE` and clears the mark. After `PlatformSettings.trialArchiveDays` more days unpaid the cycle archives the business. Archiving deletes nothing, and `POST /platform/tenants/:id/restore` brings a business back, restarting those days.

### Removal after 30 days archived

An unpaid trial that stays archived for `PlatformSettings.trialPurgeDays` (30) is removed for good by the cycle. The work is done by the database function `purge_unpaid_trial_tenant(tenant)`, which runs with the schema owner's rights and returns false, changing nothing, unless all of this holds: the business is archived and has been for that many days; its subscription is `EXPIRED` with the trial mark set; no subscription payment exists for it. It then queues the business's file keys in `storage_deletions`, records the purge in `tenant_purges`, deletes its rows from every table that has a `tenant_id` (retrying in whatever order the references allow), deletes the business, and deletes users left with no membership, no customer record and no administrator rights.

The append-only triggers (`forbid_mutation`, `payments_guard`, `refunds_guard`) allow a DELETE only for a business recorded in `tenant_purges`. Only the function writes there: the tenant and platform roles have no INSERT on it. Sign-in history is kept; it holds an email address and no link to the business.

Restoring a business before the day comes stops the removal. After it, nothing can be recovered except from a database backup.

### Main categories and extra categories

`maxBusinessTypes` on a plan is the number of **active main categories** a business may have (the name is kept from when only template categories counted). `measureUsage` counts `rental_categories` with no parent and status `ACTIVE`; subcategories and archived categories are free. `EntitlementsService.assertCanAddBusinessType` runs, under the entitlements lock, before a main category is created (blank or from a template), restored, or made from a subcategory. Sign-up creates the business's first one.

A subscription's `extraBusinessTypes` are added to the plan's limit. `PlatformSettings.extraCategoryPrice` is the price of one for a month (null: not sold); `extraCategoryPrice()` gives it for an interval (annual = × 12) and `extraCategoryLines()` the invoice line for a whole period, used by the renewal in the billing cycle and by a plan upgrade. `setExtraCategories()` is the business's own change:

| Change                                                  | Effect                                                                        |
| ------------------------------------------------------- | ----------------------------------------------------------------------------- |
| More, while trialing (or on a plan priced by agreement) | Applies at once; no invoice now                                               |
| More, on a paid subscription                            | Applies at once; an invoice for the added ones × the share of the period left |
| Fewer                                                   | Applies at once if usage fits; no credit; the next invoice is lower           |

An upgrade mid-period credits the unused part of every paid invoice of the period, the part-period extras invoices included. An administrator may set the number directly; with a price set they are billed like bought ones. On-premises the licence sets the limit and nothing is sold on top.
