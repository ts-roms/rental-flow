# End-to-end scenarios

The Playwright suite in `apps/e2e` drives the real web app in Chromium against the locally
running stack: the API, the web app, and the worker on top of PostgreSQL, Redis, object storage,
and Mailpit. It covers the 32 essential scenarios of `CLAUDE.md` §24 as far as the screens allow.

## Running it

```bash
pnpm infra:up          # PostgreSQL, Redis, object storage, Mailpit
pnpm db:deploy         # migrations
pnpm db:seed           # plans, permissions, and system roles
pnpm --filter @rentflow/e2e exec playwright install chromium   # once
pnpm test:e2e
```

`pnpm test:e2e` starts `pnpm dev` itself when nothing answers on port 4100, and reuses the
servers when they are already running. The HTML report is written to
`apps/e2e/playwright-report` (`pnpm --filter @rentflow/e2e report` opens it). The suite is not
part of `pnpm test` or `pnpm build`.

On a cold start the development API restarts once, a few seconds after it first answers (the
compiler's first emit under `tsc --watch`). `apps/e2e/global-setup.ts` therefore waits until one
API process has answered without a gap for 25 seconds, or has already been up for a minute,
before the first test.

The suite expects the web app on port 3000, the API on port 4100, and Mailpit on port 8025.
`E2E_WEB_URL`, `E2E_API_URL`, and `E2E_MAIL_URL` point it somewhere else. To run the whole stack
with the API on another port, for example because another program holds 4100:

```bash
TURBO_ENV_MODE=loose API_PORT=4110 NEXT_PUBLIC_API_URL=http://localhost:4110 \
  E2E_API_URL=http://localhost:4110 pnpm test:e2e
```

`TURBO_ENV_MODE=loose` lets Turborepo pass the two overrides through to `pnpm dev`; values set
this way win over the ones in `.env`.

The suite uses one worker and runs the spec files in name order. Inside a file the tests run in
order and share signed-in browsers; when one fails, the tests after it in that file are skipped
because they depend on it. The three files do not depend on each other.

## What the tests create

Each run registers its own businesses, employees, and customers with generated addresses at
`@example.test` and a password generated for that run and kept only in memory. Verification and
invitation links are read from Mailpit's HTTP API. Nothing is deleted afterwards: the records
stay in the development database under names beginning with `E2E`.

## Setup done without a screen

Three things are done outside the screens, in `apps/e2e/support/platform.ts` and
`apps/e2e/global-setup.ts`. They use the database package's platform client and Redis with the
environment the project's own loader provides, as the API integration harness does.

| What                                                        | Why there is no screen for it                                                                                                                          | Used by            |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ |
| Clearing the rate-limit counters in Redis before a run      | Registration is limited to ten per hour for each IP address, and every test comes from the same address.                                               | All files, once    |
| Putting a test business on the Starter or Professional plan | The plan a new business starts on is a platform setting, and the `/admin` screens need the platform administrator's password, which tests do not read. | Scenarios 1 and 31 |
| Moving a rental's hand-over and due time into the past      | Only the clock makes a rental late.                                                                                                                    | Scenarios 21 to 23 |

Two tests also call the API directly with the browser's own session cookies and CSRF token, to
show that a refusal comes from the API and not only from a hidden button: scenario 31
(features outside the plan) and scenario 32 (another business's records).

## Coverage

"UI" means every step is done through the screens with accessible locators. Spec files are in
`apps/e2e/tests`.

| #   | Scenario                         | Spec file and test                                                                                            | How it is exercised                                                                                                                                                                             |
| --- | -------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Register tenant                  | `01-rental-journey` › `01 registers a tenant`                                                                 | UI. Afterwards the business is put on the Professional plan in the database (see above).                                                                                                        |
| 2   | Complete onboarding              | `01-rental-journey` › `02 completes onboarding…` and `02b finishes onboarding: opens the public booking site` | UI, with the verification link read from Mailpit. There is no onboarding wizard; the test verifies the email address, fills in the business profile and policies, and turns the public site on. |
| 3   | Create branch                    | `01-rental-journey` › `03 creates a branch`                                                                   | UI.                                                                                                                                                                                             |
| 4   | Create employees                 | `01-rental-journey` › `04 creates an employee…`                                                               | UI, with the invitation link read from Mailpit. The employee accepts in a second browser, signs out, and signs in again.                                                                        |
| 5   | Configure roles                  | `01-rental-journey` › `05 configures roles…`                                                                  | UI. A custom role is created and given to the employee.                                                                                                                                         |
| 6   | Create categories                | `01-rental-journey` › `06 creates a category`                                                                 | UI. One custom category of individually tracked items. Templates and custom attributes are not exercised.                                                                                       |
| 7   | Create rental products           | `01-rental-journey` › `07 creates a rental product`                                                           | UI.                                                                                                                                                                                             |
| 8   | Register assets                  | `01-rental-journey` › `08 registers assets`                                                                   | UI. Two serialized assets.                                                                                                                                                                      |
| 9   | Configure rates                  | `01-rental-journey` › `09 configures rates, the deposit and the late fee, and publishes the product`          | UI. A daily rate, a fixed deposit, an hourly late fee, and a quote from the Pricing page.                                                                                                       |
| 10  | Search availability              | `01-rental-journey` › `10 searches availability on the public site`                                           | UI, on the public product page. The staff booking form's count of free units is checked in scenarios 13, 14, and 27.                                                                            |
| 11  | Create customer account          | `01-rental-journey` › `11 creates a customer account on the public site`                                      | UI, with the verification link read from Mailpit.                                                                                                                                               |
| 12  | Submit online booking            | `01-rental-journey` › `12 submits an online booking`                                                          | UI, as the customer on `/<slug>`; then checked on the staff bookings list.                                                                                                                      |
| 13  | Create staff-assisted booking    | `01-rental-journey` › `13 creates a staff-assisted booking`                                                   | UI, as the employee, for a walk-in customer added in the form.                                                                                                                                  |
| 14  | Attempt overlapping reservations | `01-rental-journey` › `14 refuses an overlapping reservation when every unit is taken`                        | UI. The form is submitted anyway and the API's refusal is shown. One browser at a time: simultaneous attempts are covered by the API integration tests, not here.                               |
| 15  | Confirm booking                  | `01-rental-journey` › `15 confirms the online booking`                                                        | UI; then checked in the customer's account.                                                                                                                                                     |
| 16  | Process payment                  | `01-rental-journey` › `16 processes a payment for the rental charges`                                         | UI. A cash payment recorded by staff. Also checks that the hand-over is blocked until payment. Online gateway payments and bank-transfer verification are not exercised.                        |
| 17  | Collect deposit                  | `01-rental-journey` › `17 collects the security deposit`                                                      | UI.                                                                                                                                                                                             |
| 18  | Generate contract                | `01-rental-journey` › `18 generates the rental agreement, opens the PDF, and records the acknowledgment`      | UI. The test also fetches the signed link the page was given and checks that the file is a PDF.                                                                                                 |
| 19  | Check out rental                 | `01-rental-journey` › `19 checks out the rental`                                                              | UI. Inspection photographs are not uploaded.                                                                                                                                                    |
| 20  | Extend rental                    | `01-rental-journey` › `20 extends the rental by a day`                                                        | UI.                                                                                                                                                                                             |
| 21  | Return rental                    | `01-rental-journey` › `21–23 returns the rental late, records damage, and charges the late fee`               | UI, after the rental is moved into the past in the database (see above).                                                                                                                        |
| 22  | Record damage                    | same test                                                                                                     | UI.                                                                                                                                                                                             |
| 23  | Calculate late fees              | same test                                                                                                     | UI. The fee shown before and charged after the return is checked: three started hours at ₱100.                                                                                                  |
| 24  | Deduct approved deposit          | `01-rental-journey` › `24 deducts the damage charge and the late fee from the deposit`                        | UI.                                                                                                                                                                                             |
| 25  | Refund remaining deposit         | `01-rental-journey` › `25 refunds the rest of the deposit`                                                    | UI.                                                                                                                                                                                             |
| 26  | Complete transaction             | `01-rental-journey` › `26 completes the transaction…`                                                         | UI. The extension is paid, nothing is owed, and the booking is Completed for staff and customer.                                                                                                |
| 27  | Verify inventory                 | `01-rental-journey` › `27 verifies inventory…`                                                                | UI. The damaged unit is held back; the other unit stays held by the staff booking.                                                                                                              |
| 28  | Verify financial ledger          | `01-rental-journey` › `28 verifies the financial ledger…`                                                     | UI. Trial balance by account, the number of entries, and the Finance page totals.                                                                                                               |
| 29  | Generate reports                 | `01-rental-journey` › `29 generates reports from the recorded data`                                           | UI for the Bookings, Rentals, Stock & usage, Customers, Money, and Analytics tabs and the dashboard. The CSV export is fetched from the link on the page.                                       |
| 30  | Use AI Assistant                 | `01-rental-journey` › `30 uses the AI assistant in heuristic mode`                                            | UI. The owner gets figures from the records; the employee is refused a question their role does not cover.                                                                                      |
| 31  | Test subscription entitlements   | `02-subscription-entitlements` › `31a` to `31e`                                                               | UI with the plan set in the database (see above), plus direct API calls for features outside the plan.                                                                                          |
| 32  | Verify tenant isolation          | `03-tenant-isolation` › `32a` to `32d`                                                                        | UI for two businesses in two browsers, plus direct API calls from the second business against the first one's records.                                                                          |

## Not covered

- Signing in as the platform administrator and the `/admin` screens. They need the platform
  administrator's password, which tests do not read.
- The other two inventory models (counted stock and bookable resources) and hourly, weekly, and
  monthly rates. The journey uses serialized assets on a daily rate. The API integration tests
  cover the other models and rate units.
- Simultaneous booking attempts, webhook retries, and duplicate payments. These are covered by
  the API integration tests.
- Photograph and document uploads, maintenance, notifications other than the emails the journey
  follows, online payment through a gateway, and the customer portal's requests.
- Browsers other than Chromium.
