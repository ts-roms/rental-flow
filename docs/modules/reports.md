# Reports

Phase 11 (in progress). Read-only figures drawn from several domains at once. The module owns no records: where another module already works a figure out, its service is used, so a report cannot drift from the page it summarises.

Code: `apps/api/src/modules/reports`. Shared types: `packages/types/src/reports.ts`. Request rules and the documented response: `packages/validation/src/reports.ts`. SDK: `api.reports`. Screen: the business dashboard at `/app` (`apps/web/src/app/app/overview.tsx`, cards in `apps/web/src/components/dashboard`).

The money reports (`/finance/*`) live with payments; see [payments](payments.md#reports-need-financeread).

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

## On the dashboard

The cards share one TanStack Query entry, `queryKeys.dashboard.stats(...)`, and each reads its own section. `AppQueryClient` (`apps/web/src/lib/query-client.ts`) refreshes the dashboard whenever bookings, rentals, the catalogue and stock, payments, finance, maintenance or customer requests are invalidated (`DASHBOARD_SOURCES` in `lib/query-keys.ts`), so a change only names the data it changed.

## Tests

`apps/api/test/reports.integration.spec.ts`: figures for a business with something in every section, agreement with each list and report it replaces, the default previous period, validation, sections by role and custom role, branch restriction, and tenant isolation (another business's records never counted; a business named in the request ignored). `packages/validation/src/reports.spec.ts` covers the query rules.
