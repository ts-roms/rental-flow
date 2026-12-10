# Audit report

Phase 12 audit of RentFlow, carried out on 2026-12-10 against the working tree on branch `ui-redesign`. This report says what was checked, what was found and fixed, and what is still open. Nothing here has run on a real host or in GitHub Actions; every result is from one development machine.

## Summary

| Area                      | Result                                                                                             |
| ------------------------- | -------------------------------------------------------------------------------------------------- |
| Static checks             | Lint, type-check, format check and build pass                                                      |
| Unit tests                | 413 pass (API 224, validation 136, config 26, worker 15, SDK 12)                                   |
| API integration tests     | 301 pass in 15 files                                                                               |
| Browser end-to-end tests  | 38 pass (Chromium), covering the 32 specified scenarios                                            |
| Security audit            | Seven defects found and fixed; eleven weaknesses remain open (listed below)                        |
| Migrations from zero      | All 14 apply to an empty database; the resulting schema is identical to the development database   |
| Backup and restore        | Performed: 88 tables and 1,033,229 rows restored and matched; row-level security works in the copy |
| Container images          | All four build; the API image went from 858 MB to 444 MB                                           |
| Staging stack             | Ran locally behind the proxy with all services healthy; never run on a real host                   |
| Compliance (privacy, tax) | Not assessed. Needs outside validation before production                                           |

The platform is **not yet ready for production**. The code and tests are in good order, but the items under [Before production](#before-production) need people and accounts outside this repository.

## What was tested

### Static checks and unit tests

`pnpm lint`, `pnpm typecheck`, `pnpm format:check`, `pnpm build` and `pnpm test` were run after the last code change.

### API integration tests

`pnpm test:integration` runs the real application against PostgreSQL, Redis, object storage and a recording mail transport. Fifteen files cover authentication, access, tenant isolation, billing, catalogue, pricing, bookings, rentals, payments, the storefront and portal, maintenance, notifications, reports, the assistant, health and security. See [testing-strategy.md](testing-strategy.md).

### Security tests

`apps/api/test/security.integration.spec.ts` was added in this phase:

- Every route the application registers (about 300, read from the router itself) refuses a caller who is not signed in, unless it is on an explicit list of public routes. A new public route has to be added to that list on purpose.
- Forged and tampered session cookies are refused.
- Responses carry the protective headers and do not name the framework. Cross-origin reads are allowed only from the configured site, and a state-changing request from another origin is refused.
- Errors (unknown route, broken JSON, oversized body) answer in the standard shape without stack traces, file paths or database names.
- Sign-in and password-reset answers are the same whether or not the address has an account.
- Hostile text (SQL fragments, script tags, template syntax, path traversal) is stored and searched as plain text. Values with a fixed shape refuse it.
- A request body cannot set the tenant, the id, the status or timestamps of a record; another business's branch cannot be borrowed; staff cannot raise their own role.
- Every change needs the session's own anti-forgery token; a signed-out session stops working at once.
- The application's database role cannot update or delete history and money records.
- Only the two CSV import routes accept a body over 100 kB.

Tenant isolation at the database is tested separately in `tenant-isolation.integration.spec.ts`, including a check that every table with a `tenant_id` column has forced row-level security or is closed to the application role.

### Concurrency and load

- Simultaneous bookings of one asset, one court slot and counted stock, the last use of a discount code, two cashiers taking the same payment, and a gateway notification delivered several times at once are all tested (`bookings` and `payments` integration specs).
- A burst test sends 200 booking requests, 25 at a time, for 5 cars over 10 days. Exactly 50 succeed, 150 are refused cleanly, and no car is booked twice. Measured on the development machine: between 9 and 21 bookings a second across runs when every request contends for the same product, depending on what else the machine was doing. Requests that cannot get a database connection in time are told to try again, and the test retries them. This is one measurement on one laptop, not a capacity figure.

No load test of the payment path, of reports on large data, or of many businesses at once has been done.

### Browser end-to-end tests

`apps/e2e` (Playwright, Chromium) drives the real web application. 38 tests cover the 32 scenarios in the specification as one ordered journey plus two smaller files. [e2e-scenarios.md](e2e-scenarios.md) maps each scenario to its test and says which steps were set up outside the screen.

### Migrations, backup and restore

Recorded in [../deployment/backup-recovery.md](../deployment/backup-recovery.md). All 14 migrations were applied to an empty database and the schema compared with the development database: identical. A backup was restored into a new database and compared fact by fact (rows, policies, constraints, indexes, triggers, grants, migration history), and row-level security was exercised in the copy with a real login as the application role.

### Deployment

Recorded in [../deployment/staging.md](../deployment/staging.md) and [../deployment/production.md](../deployment/production.md). The staging stack was run locally behind the proxy: sign-up, a tenant-scoped read, a queued email, and a signed upload and download all worked.

## Defects found and fixed in this phase

| #   | Defect                                                                                                                                          | Fix                                                                                                              | Test                                            |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 1   | Routes declared with an empty permission list (document upload, confirm, delete) skipped the ended-subscription and plan-feature checks         | The guard applies the business, subscription and plan checks to any route that declares permissions or a feature | `saas.integration.spec.ts`                      |
| 2   | The application's database role could read the name and email of every user on the platform                                                     | Row-level security on `users`: only members, customers and past actors of the current business are visible       | `tenant-isolation.integration.spec.ts`          |
| 3   | An upload's type was the sender's word; a web page could be stored as a "picture"                                                               | The first bytes are read on confirmation and must match the announced type, or the file is removed               | `file-signature.spec.ts`, `rentals` integration |
| 4   | Every JSON route accepted a 1 MB body                                                                                                           | 100 kB everywhere except the two CSV imports                                                                     | `security.integration.spec.ts`                  |
| 5   | Booking history, stock movements, payment allocations, receipts, download history, extensions and condition records could be rewritten by a bug | Update and delete revoked from both runtime roles; delete revoked on payments, refunds and charges               | `security.integration.spec.ts`                  |
| 6   | Under a burst, requests that waited over two seconds for a database connection failed with a server error                                       | Requests wait up to ten seconds; one that still cannot start is answered 503 "busy, try again"                   | `all-exceptions.filter.spec.ts`, burst test     |
| 7   | After opening the emailed verification link, the dashboard still asked to verify the address until the page was reloaded                        | The in-flight account request is cancelled before refetching                                                     | End-to-end journey                              |

Also fixed: the web application now sends `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` and, over HTTPS, `Strict-Transport-Security`; the plan-limit message said "1 active branches".

## Open weaknesses

None of these is fixed. Each is described in [../security/security-architecture.md](../security/security-architecture.md) and [../security/threat-model.md](../security/threat-model.md).

| Weakness                                                                                             | Risk                                                               |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| No multi-factor authentication                                                                       | A stolen password is enough to sign in                             |
| No default rate limit: 37 sensitive routes are limited, the rest are not                             | An authenticated caller can flood unlisted routes                  |
| Five wrong passwords lock an account for 15 minutes                                                  | Someone who knows an address can keep its owner locked out         |
| Uploads are checked by type, not scanned for malware                                                 | A harmful PDF or image can be stored and later downloaded by staff |
| No content security policy on the web application                                                    | A script injection flaw, if one exists, would not be contained     |
| One signing secret and one anti-forgery secret, with no rotation path                                | Rotating either signs everyone out                                 |
| A verified custom domain is never re-checked; an unverified claim holds the name                     | A lapsed domain keeps pointing at a store; a name can be squatted  |
| Failed anti-forgery and permission checks are not recorded as security events                        | Probing is visible only in request logs                            |
| `maintenance_work_orders.block_id` references an allocation by id alone, not by tenant and id        | Relies on row-level security rather than the key                   |
| Module boundaries are by convention; the platform database connection is imported by several modules | A careless change could run tenant work without row-level security |
| The database connection pool is the driver default (10 per process) and is not configurable          | Throughput under bursts is limited; see the burst test             |

## Not built

Carried from earlier phases and still absent: language-model providers for the assistant, an online payment gateway other than the stand-in, an e-signature provider, text-message delivery, scheduled reports, tax by category, error monitoring, and the super-admin support tickets. [PROGRESS.md](../../PROGRESS.md) lists every deferred item with its phase.

## Not verified

- CI has never run. The workflow has four jobs (checks and tests with a backup-and-restore step, browser tests, image builds); none has executed on GitHub.
- Nothing has run on a real host: public certificates, custom domains over HTTPS, managed PostgreSQL, real object storage and a real mail relay are untested.
- The super-admin screens were not driven by the browser tests.
- The browser tests use serialized assets at a daily rate. Counted stock, bookable resources and hourly, weekly and monthly rates are covered by the API tests only.
- Browsers other than Chromium, and phone-sized screens, were not tested automatically.
- Backup of object storage (`backup.sh --objects`) was not run.
- Point-in-time recovery is not set up; a restore returns to the last dump.

## Before production

1. Run the CI workflow and fix what it finds.
2. Deploy to a real staging host and repeat the smoke checks there.
3. Have the privacy position reviewed against the Data Privacy Act and National Privacy Commission guidance (registration, privacy notice, consent for marketing messages, retention, breach procedure).
4. Have invoicing and receipts reviewed against Bureau of Internal Revenue requirements. The receipts the system issues are acknowledgements, not official receipts.
5. Choose and integrate a payment gateway, and test its notifications against the provider's own test mode.
6. Decide on multi-factor authentication, a default rate limit and malware scanning.
7. Set up error monitoring, log shipping, alerting and scheduled backups with an off-site copy, and rehearse a restore on the real infrastructure.
8. Commission an independent penetration test.
