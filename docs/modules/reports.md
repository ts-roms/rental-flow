# Reports

Phase 11. Dashboard figures, operational, financial and analytics reports over any period, and CSV files.

Code: `apps/api/src/modules/reports`. Shared types: `packages/types/src/reports.ts`. Request rules: `packages/validation/src/reports.ts`. Screens: `apps/web/src/app/app/reports`, and the dashboard at `/app`.

Every figure is counted from the business's own rows at the moment of asking, inside the tenant transaction (so row-level security applies), and within the branches the person asking may reach. Nothing is stored, cached, estimated or sampled.

## Dashboard: `GET /reports/dashboard`

Every figure on the business dashboard in one answer, instead of one count request per figure.

| Query      | Meaning                                                                                                        |
| ---------- | -------------------------------------------------------------------------------------------------------------- |
| `from`     | First day of the period, `YYYY-MM-DD` in the business's time zone                                              |
| `to`       | Last day, included. At most a year after `from`                                                                |
| `prevFrom` | First day of the period to compare with. Give it with `prevTo`, or leave both out                              |
| `prevTo`   | Last day of the period to compare with. Left out, the comparison is the same number of days just before `from` |

| Section            | Needs              | Figures                                                                                                     |
| ------------------ | ------------------ | ----------------------------------------------------------------------------------------------------------- |
| `bookings`         | `bookings.read`    | Bookings whose time overlaps each period, in total and by status; pending bookings whenever they take place |
| `customerRequests` | `bookings.read`    | Requests waiting for an answer, as `GET /customer-requests/open-count`                                      |
| `rentals`          | `rentals.read`     | Rentals out now, and those past their return time                                                           |
| `assets`           | `inventory.read`   | Individually tracked units by operational status, retired included                                          |
| `maintenance`      | `maintenance.read` | The same figures as `GET /maintenance/overview`                                                             |
| `finance`          | `finance.read`     | `GET /finance/summary` for the period and for the previous period                                           |

- **Who sees what.** Each section needs the permission its own page needs, and is left out when the caller lacks it. A caller who can read none of them gets `403 PERMISSION_DENIED`. The route has no `@RequirePermissions` because it needs any one of these, not all; the service enforces it.
- **Which business.** Always the one of the session. A business named in the query or a header is ignored, and every query runs through `TenantDb` with row-level security.
- **Branches.** A member restricted to branches is counted only in those branches, as in every list.
- **Same numbers as the lists.** Booking counts use the booking list's period filter (starts before the period ends, ends after it starts), after letting expired holds lapse just as the list does. Rental and asset counts use the list filters. The integration test compares every figure with the endpoint it replaces.

### On the dashboard page

The cards share one TanStack Query entry, `queryKeys.dashboard.stats(...)`, and each reads its own section. `AppQueryClient` (`apps/web/src/lib/query-client.ts`) refreshes the dashboard whenever bookings, rentals, the catalogue and stock, payments, finance, maintenance or customer requests are invalidated (`DASHBOARD_SOURCES` in `lib/query-keys.ts`), so a change only names the data it changed.

### Dashboard tests

`apps/api/test/reports.integration.spec.ts`: figures for a business with something in every section, agreement with each list and report it replaces, the default previous period, validation, sections by role and custom role, branch restriction, and tenant isolation (another business's records never counted; a business named in the request ignored). `packages/validation/src/reports.spec.ts` covers the query rules.

## What is not here yet

- **Scheduled or emailed reports**, and **PDF or spreadsheet files**. Files are CSV.
- **Tax by category.** Tax collected is one figure, from the ledger's tax account. A business has one tax rate.
- **Discounts by code.** The discount figure is a total; the breakdown by discount code is not reported.
- **Comparison with a previous period** on every report. Only the analytics report carries the previous period's bookings and value.
- **A cap on how much a report reads.** A period is limited to 366 days, and files to 10,000 rows, but a very large business would want these moved to a read replica or pre-aggregated. Not measured under load yet (Phase 12).
- **Quantity stock that changes during the period.** Units of counted stock are today's rentable quantity, so past utilization is measured against today's stock.

## Endpoints

All under `/api/v1/reports`. The business always comes from the session. Each needs `reports.read` **and** the permission for the records it is counted from, so a report never shows more than the screens it summarises.

| Endpoint             | Also needs                                      | What it holds                                                                                               |
| -------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `/dashboard`         | one of the section permissions (above)          | Every dashboard figure for a period and the one before                                                      |
| `/dashboard/metrics` | `tenant.read` only                              | Today at a glance. Each block is `null` unless the person holds the permission for it (see below)           |
| `/bookings`          | `bookings.read`                                 | Bookings created in the period: by status, channel, day, category and rental type; value; cancellations     |
| `/rentals`           | `rentals.read`                                  | Hand-overs, returns, late returns, average length, extensions, damage reports, late fees, overdue right now |
| `/inventory`         | `inventory.read`                                | Assets and resources by status, counted stock, and utilization per product                                  |
| `/maintenance`       | `maintenance.read`                              | Requests, work orders, cost, hours out of service, the units with the most work                             |
| `/customers`         | `customers.read`, `bookings.read`               | Total, new, active and returning customers, and who booked most                                             |
| `/financial`         | `finance.read`                                  | The finance summary, plus discounts given, penalties, and revenue and collections by branch                 |
| `/analytics`         | `bookings.read`, `inventory.read`, plan feature | Best and most rented products, underused products, peak weekdays and hours, demand by week, retention       |
| `/export`            | depends on the file (below)                     | One table as a CSV file                                                                                     |

`/analytics` needs the `advanced_reports` plan feature (Professional and above); without it the answer is `403 FEATURE_NOT_IN_PLAN`. The other reports are in every plan.

The dashboard blocks and their permissions: bookings and branches (`bookings.read`), rentals (`rentals.read`), customers (`customers.read`), money (`finance.read`), inventory (`inventory.read`), maintenance (`maintenance.read`). Branch revenue is `null` without `finance.read`.

## Filters

`from` and `to` (required, calendar dates in the business's timezone, both included, at most 366 days), `branchId`, `categoryId`, `inventoryModel` (`SERIALIZED`, `QUANTITY`, `RESOURCE`).

A person limited to branches gets those branches whatever `branchId` says: asking for a branch outside them gives empty figures, not an error and not the other branch's numbers. Customer totals (`total`, `newCustomers`) are for the whole business, because a customer does not belong to a branch.

The money report's ledger figures (revenue, collections, tax, deposits, refunds) follow the period and the branch only: a ledger entry is not tied to a category. Its discount figure does follow the category and rental type.

## How each figure is counted

| Figure                  | Definition                                                                                                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bookings in a period    | Created in the period, drafts excluded. With a category or rental type filter: bookings with at least one matching line                                                                     |
| Booked value            | Rental charges of the matching lines of bookings that went ahead (`CONFIRMED`, `CHECKED_OUT`, `COMPLETED`). Deposits are not included. This is what was booked, not what was earned or paid |
| Conversion              | Bookings that were ever confirmed (`CONFIRMED`, `CHECKED_OUT`, `COMPLETED`, `NO_SHOW`) ÷ bookings created                                                                                   |
| Utilization             | Hours booked ÷ (units × hours in the period). Hours booked are the time kept for bookings that went ahead, buffers included, cut to the period; a unit handed over early counts from then   |
| Units                   | Assets not retired, resources not inactive, and counted stock that is rentable now                                                                                                          |
| Revenue, tax, deposits  | From the double-entry ledger, through the same `FinanceReportsService` the Finance screen uses. See [payments.md](payments.md)                                                              |
| Discounts               | Sum of `discountTotal` in the immutable pricing snapshot of each line of bookings that went ahead                                                                                           |
| Penalties               | Late fees and damage recoveries recognised in the ledger                                                                                                                                    |
| Overdue now             | Rentals still out whose due time has passed, as of the request, whatever the period                                                                                                         |
| Hours out of service    | Start to completion of completed work orders that took the unit out of service                                                                                                              |
| Active customers        | Customers with a booking created in the period that was ever confirmed. Returning: those who also had one before the period. Retention = returning ÷ active                                 |
| Peak weekdays and hours | Start times of bookings that went ahead and start in the period, in the business's timezone. Weekday 0 is Monday                                                                            |

Money is `numeric` in PostgreSQL and `Decimal` in the API; no figure passes through a floating-point number. Percentages are rounded to one decimal and never exceed 100.

The dashboard's money block is the finance summary's own output for the month so far, so the dashboard, the Finance screen and the financial report always agree. An integration test compares them.

## CSV files

`GET /reports/export?report=<name>&from=…&to=…` with the same filters. `Content-Disposition: attachment`, UTF-8 with a byte-order mark, CRLF line ends, at most 10,000 rows.

| File          | Also needs                        | Rows                                            |
| ------------- | --------------------------------- | ----------------------------------------------- |
| `bookings`    | `bookings.read`, `customers.read` | One per booking created in the period           |
| `utilization` | `inventory.read`                  | One per product                                 |
| `customers`   | `customers.read`, `bookings.read` | One per customer with a booking that went ahead |
| `maintenance` | `maintenance.read`                | One per unit with work created in the period    |
| `collections` | `finance.read`                    | One per day                                     |
| `overdue`     | `rentals.read`                    | One per rental overdue now                      |

**Formula injection.** Names and reasons are typed by customers and staff. Any text cell that starts with `=`, `+`, `-`, `@`, tab or carriage return is written with a leading apostrophe, so a spreadsheet shows it as text instead of running it. Number columns are written bare only when they hold a plain number.

Each download is written to the audit log (`report.exported`, with the report, period and row count) and is rate limited to 30 per person per ten minutes.

## Tests

`apps/api/test/reports-ai.integration.spec.ts` builds a business with known bookings, a payment and an overdue rental, and checks each figure against what was created; the branch, category and rental-type filters; the CSV file including a formula-shaped customer name; that another business, a role without the permission, and a manager limited to one branch each get only their own; and the plan gate on analytics. `apps/api/src/modules/reports/application/reports.spec.ts` covers CSV escaping and percentages.
