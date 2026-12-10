# Payments, deposits, refunds, and the ledger

Phase 8. Takes money for a booking, holds and settles its security deposit, pays money back, and keeps a double-entry ledger of all of it.

Code: `apps/api/src/modules/payments`. Shared types: `packages/types/src/payments.ts`. Request rules: `packages/validation/src/payments.ts`.

## What is not here yet

- **A real payment gateway.** The adapter interface, signature-verified notifications and the whole online path are built and tested against a stand-in (`sandbox`) that moves no money. A Philippine gateway adapter needs a merchant account and its own review. Customers can start an online payment from their account area (Phase 9) when a gateway is configured; staff have no screen to start one.
- **Official receipts and invoices.** The receipt is an acknowledgment of payment. It is not a BIR-registered official receipt or invoice, and says so on its face. Registration, numbering authority and the required fields need compliance validation before production.
- **Customer credit.** A payment may not exceed what is owed, so there is no balance carried for a customer.
- **Accrual accounting.** Income is recognised when money is received (cash basis). Unpaid charges are shown as outstanding, not posted as receivables.
- **Automatic refunds.** Cancelling a booking moves no money. The page shows what the cancellation terms would give back; staff decide and refund.
- **Subscription billing** (the platform's own invoices to businesses) is separate and still recorded by a platform administrator.
- Tax per category, discounts and tax reports, expense accounts, payout reconciliation against the gateway, and purging of expired idempotency keys.

## What a booking owes

Nothing about a balance is stored. `GET /bookings/:id/finance` works every figure out from the records, with the same code that decides whether money may move (`loadPosition` in `finance.support.ts`).

| Thing owed        | Due                                                  | Paid                                                     |
| ----------------- | ---------------------------------------------------- | -------------------------------------------------------- |
| Rental charges    | `bookings.rental_charges` (tax included)             | payments + deposit deductions − refunds                  |
| Security deposit  | `bookings.deposit_amount`, while the booking is open | collected; **held** = collected − deducted − refunded    |
| Each extra charge | its amount while `PENDING`                           | payments + deposit deductions − refunds, for that charge |

- A payment awaiting confirmation is shown separately and does not count as paid.
- Once a booking is cancelled, rejected, expired or a no-show, nothing more is due: the rental charges due become what was paid and kept, so the balance is zero and what is refunded reduces both.
- The deposit stops being "to collect" once the booking is completed.

## Taking money (`POST /payments`)

| Method                  | Counts                                                              |
| ----------------------- | ------------------------------------------------------------------- |
| Cash, card terminal     | At once                                                             |
| Bank transfer, e-wallet | After `POST /payments/:id/verify` by someone with `payments.verify` |
| Online                  | When the gateway's signed notification says it succeeded            |

- **Never more than is owed.** With no `allocations`, money goes to the rental charges, then the deposit, then extra charges, oldest first. With `allocations`, the parts must add up to the amount and each must fit what is still owed on its target. Anything beyond is refused (422).
- The booking row is locked for every step, so two people taking payment at once cannot together take more than is owed. Tested with six simultaneous full payments: one succeeds.
- A person with `payments.verify` may record a transfer as already checked (`verified: true`). A cashier cannot vouch for their own transfer.
- Verifying re-checks what is owed. If the booking was paid another way meanwhile, the verification is refused: reject the payment and record what is still owed.
- A rejected payment (`POST /payments/:id/reject`) was never posted, so nothing is reversed.
- Card numbers and CVVs are never entered, sent to, or stored by RentFlow. A card-terminal payment records only the slip reference staff type.

A payment that has succeeded is never edited or deleted (enforced by a database trigger: amount, currency, booking, method and a final status cannot change). Mistakes are corrected with a refund.

## Deposits

A deposit is money owed back to the customer. It is recorded in `deposit_movements` (append-only) and in the ledger as a **liability**.

| Movement    | When                                                          | Ledger                               |
| ----------- | ------------------------------------------------------------- | ------------------------------------ |
| `COLLECTED` | A payment with a deposit part succeeds                        | Dr cash, Cr Customer deposits held   |
| `DEDUCTED`  | `POST /bookings/:id/deposit/deduct` (needs `payments.refund`) | Dr Customer deposits held, Cr income |
| `REFUNDED`  | A deposit refund is paid                                      | Dr Customer deposits held, Cr cash   |

A deduction names what it pays: an extra charge (`chargeId`), or the rental charges. It cannot exceed the deposit held or what is still owed on that target. **Deducting is the only way deposit money reaches an income account.**

## Refunds (`POST /refunds`, needs `payments.refund`)

- A refund of rental charges or an extra charge names the payment it reverses and is capped by what that payment put towards that target, less what was already refunded from it.
- A deposit refund is capped by the deposit held. It may name the payment, or be paid back by hand with a method.
- A refund of an online payment goes back through the gateway: the refund is recorded as in progress, the gateway is called outside any database transaction, and the result is recorded. A refund in progress already counts against what can be refunded.
- A charge that money has gone towards cannot be waived; refund first.

## Sending a request twice

`POST /payments`, `POST /refunds` and `POST /bookings/:id/deposit/deduct` require an `Idempotency-Key` header (16–80 letters, digits, `-`, `_`). Without it: 400 `IDEMPOTENCY_KEY_REQUIRED`.

The key is claimed in the same transaction as the work (`idempotency_keys`, unique per business). A second request with the same key waits for the first, then returns the first one's result and does nothing. The same key with different content is refused: 422 `IDEMPOTENCY_KEY_REUSED`. A request that fails releases its key. Keys are kept for seven days.

Verify, reject and receipt need no key: each can only happen once by its nature.

## The ledger

Accounts are created for a business the first time something is posted.

| Code | Account                    | Type      | Used for                                  |
| ---- | -------------------------- | --------- | ----------------------------------------- |
| 1000 | Cash on hand               | Asset     | Cash                                      |
| 1010 | Bank and e-wallet          | Asset     | Bank transfers, e-wallets                 |
| 1020 | Card terminal clearing     | Asset     | Card terminal slips until settled         |
| 1030 | Payment gateway clearing   | Asset     | Online payments until paid out            |
| 2000 | Customer deposits held     | Liability | Deposits                                  |
| 2100 | Tax collected              | Liability | Tax inside rental charges                 |
| 4000 | Rental revenue             | Revenue   | Rental charges and extensions, net of tax |
| 4100 | Late fees                  | Revenue   | Late fees                                 |
| 4200 | Damage and loss recoveries | Revenue   | Damage and missing-item charges           |
| 4300 | Service revenue            | Revenue   | Other service charges                     |

Each successful payment, each paid refund and each deposit deduction posts **one entry** whose debits equal its credits (`domain/posting.ts`, pure functions with unit tests). Nothing else writes to `financial_ledger`.

**Tax.** The tax share of a booking is read from its price snapshots. The tax inside each payment is worked out on the running total paid, not on each amount alone, so however a bill is split across payments and refunds, the tax recognised equals the tax on the net amount paid, to the centavo. Extension charges carry the booking's tax share; late fees, damage, missing items and services are posted without tax. This treatment has not been reviewed by an accountant.

**Guarantees in the database**, independent of the application:

- `financial_ledger`, `deposit_movements` and `payment_allocations` are append-only: `UPDATE` and `DELETE` are revoked from the runtime roles and blocked by trigger for every role.
- A deferred constraint trigger refuses to commit a ledger entry whose debits and credits differ or that mixes currencies.
- Each line is a debit or a credit, never both, never negative.

## Gateway notifications (`POST /api/v1/webhooks/payments/:provider`)

Public, rate-limited by address, and the only way an online payment changes state.

1. Only the configured provider's path exists; any other is 404.
2. The signature is verified over the exact bytes received (the API keeps the raw body) before the body is read. The sandbox uses `X-Sandbox-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">`, compared in constant time, and refuses anything older than five minutes. A failed check is 401 `INVALID_SIGNATURE` and a security event.
3. The event is recorded once by `(provider, event_id)` in `webhook_events`. The same event again returns `DUPLICATE` and does nothing.
4. The business is found from the payment the event names (`payments.provider`, `provider_ref`), never from anything in the body.
5. The gateway's amount and currency must equal the record, or nothing is settled (`FAILED`, and a security event).
6. Settlement runs with the booking locked and only if the payment is still pending, so a second event for the same payment under a new id is ignored.

`webhook_events` is reachable only with the platform connection; the tenant runtime role has no rights on it.

If a booking was paid another way while an online payment was in progress, the online payment is still recorded when it succeeds (the money has been taken) and is there to refund.

### Configuration

| Setting                  | Meaning                                                                                                         |
| ------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `PAYMENT_PROVIDER`       | `none` (default: staff record payments) or `sandbox`. `sandbox` is refused in production                        |
| `PAYMENT_WEBHOOK_SECRET` | At least 32 characters. Required with a provider. `dev-only` placeholders are refused in staging and production |

### Adding a gateway

Implement `PaymentProvider` (`providers/payment-provider.ts`: `createCheckout`, `parseWebhook`, `refund`), register it in `PaymentProviders`, add its key to `PAYMENT_PROVIDER`. Adapters translate and verify; they hold no business rules. Gateway calls are made outside database transactions.

## Receipts (`POST /payments/:id/receipt`)

Issued once per successful payment by someone with `payments.record`; asking again returns the same one. Numbers (`R-000001`…) come from a per-business counter that moves in the same transaction, so they run without gaps. The PDF is stored privately like every other file and opened through a short-lived link; it needs `payments.read`, is not listed to people without it, and cannot be removed.

## Payment before hand-over

`business_settings.handover_payment`, edited in business settings:

| Value            | Asked for before a booking is handed over |
| ---------------- | ----------------------------------------- |
| `NONE`           | Nothing                                   |
| `DEPOSIT`        | The security deposit                      |
| `FULL` (default) | The rental charges and the deposit        |

`GET /bookings/:id/check-out` reports what is missing in `paymentProblems`. Hand-over is refused while any remain, unless someone with `rentals.manage` sends `withoutPayment: true`; the audit entry records that.

## Reports (need `finance.read`)

| Endpoint                     | Shows                                                                                                                                                                                                                                                    |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /finance/summary`       | For a period (days in the business's timezone, at most a year) and optionally a branch: collections by method and by day, refunds, income by kind net of tax, tax collected, deposits collected / deducted / refunded and held now, and what is owed now |
| `GET /finance/outstanding`   | Bookings that are confirmed, out or completed and still owe something                                                                                                                                                                                    |
| `GET /finance/ledger`        | Entries with both sides; filter by period, account, booking                                                                                                                                                                                              |
| `GET /finance/trial-balance` | Debits and credits per account, with totals                                                                                                                                                                                                              |

A member restricted to branches sees only those branches in every list and report.

## Permissions

| Permission        | Allows                                              | Roles (besides owner and administrator)                    |
| ----------------- | --------------------------------------------------- | ---------------------------------------------------------- |
| `payments.read`   | See payments, deposits, refunds, balances, receipts | Branch manager, rental manager, cashier, staff, accountant |
| `payments.record` | Take payments, issue receipts                       | Branch manager, rental manager, cashier                    |
| `payments.verify` | Confirm or reject transfers and e-wallet payments   | Branch manager, accountant                                 |
| `payments.refund` | Refund payments; deduct from and refund deposits    | Branch manager, accountant                                 |
| `finance.read`    | Ledger and financial reports                        | Branch manager, accountant                                 |

## Tests

- Unit: posting rules (balance for a thousand awkward splits, deposits never in income, exact tax across part payments and refunds), spreading a payment, request fingerprints, sandbox signatures.
- Integration (`apps/api/test/payments.integration.spec.ts`, 14 tests): the three exit criteria — every entry balances in every scenario (checked through the trial balance and directly in the database); replayed requests, bursts of the same request, and replayed or forged notifications create nothing twice; a deposit is a liability until deducted — plus concurrency, roles, branch restriction, tenant isolation with a direct row-level-security check, and attempts to edit history.
