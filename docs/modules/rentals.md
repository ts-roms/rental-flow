# Rentals, agreements, and documents

Phase 7. Takes a confirmed booking to completed: hand-over, changes while it is out, and return. Also the rental agreement and private file storage.

Code: `apps/api/src/modules/rentals`, `apps/api/src/modules/documents`, `apps/api/src/common/storage`.

## What is not here yet

- **Collection at the return desk.** Payments, deposit deductions and refunds are their own steps (see `payments.md`); the return form records charges and does not take money itself. Hand-over checks payment according to the business's rule (`paymentProblems`, `withoutPayment`). A charge that money has gone towards cannot be waived.
- **Electronic signatures.** See [Acknowledgment](#acknowledgment-is-not-a-signature).
- **Partial returns.** Everything in a rental comes back in one step.
- **Remote acknowledgment.** Customers can see and download their agreements and follow their rentals in the account area (Phase 9), but an agreement is still acknowledged at the desk.
- **Repair workflow.** A damage report can be turned into a maintenance request and work order; see [maintenance](maintenance.md).

## Lifecycle

```
booking CONFIRMED ──hand over──▶ rental ACTIVE, booking CHECKED_OUT
                                   │  extend, add charge, waive charge
                                   ▼
                    take back ──▶ rental RETURNED, booking COMPLETED
```

One rental per booking (`rental_transactions.booking_id` is unique per tenant). "Overdue" is not stored: it is an active rental whose `due_at` has passed.

### Hand-over (`POST /rentals`)

`GET /bookings/:id/check-out` reports readiness: **problems** stop the hand-over, **warnings** do not.

| Problem                                                             | Warning                                 |
| ------------------------------------------------------------------- | --------------------------------------- |
| Booking is not confirmed                                            | The rental has not started yet          |
| The booked period has already ended                                 | No verified, unexpired document on file |
| Customer is blocked or archived                                     | A document on file has expired          |
| An asset is in maintenance, damaged, lost or retired                |                                         |
| An asset is still out on another rental                             |                                         |
| No acknowledged agreement (unless a manager sets `withoutContract`) |                                         |

The request is refused with `409 NOT_READY` and the problems as details. Handing over without an acknowledged agreement needs `rentals.manage`, is flagged on the rental, and is audited.

Every unit the booking holds goes out. Per unit the desk may record readings (odometer, fuel, accessories, notes), the condition seen, a checklist, photographs and notes; that becomes a `CHECK_OUT` inspection. A recorded condition that differs from the asset's updates the asset and its condition log.

Handing over before the booked start moves the allocation's start to now. If another booking holds the unit in between, the database's exclusion constraint refuses it (`409 NOT_AVAILABLE`); counted stock is checked against peak use in the gap.

Two people handing over the same booking at once: the booking row is locked, so one succeeds and the rest get 409.

### Extension (`POST /rentals/:id/extend`, `rentals.manage`)

The allocation is stretched to the new return time plus the cleaning buffer. Assets and resources are decided by the exclusion constraint; counted stock by peak use over the added time. A clash is `409 NOT_AVAILABLE` and nothing changes.

Price: the whole period is quoted again at today's prices with the booking's add-ons and held discount, and what has already been charged (the booking's rental charges plus earlier extensions) is subtracted. The difference, never below zero, becomes an `EXTENSION` charge. The booking's stored price snapshot is not touched. Minimum and maximum duration rules are not applied to an extension: it is a manager's decision.

### Return (`POST /rentals/:id/check-in`)

Every item must be listed. Per item: readings, condition, checklist, photographs, notes; for counted stock, how many came back damaged or are missing; for assets, whether the unit is ready to rent again (`AVAILABLE`, `MAINTENANCE`, `DAMAGED`, `LOST`); any number of damage reports, each optionally with a charge.

- **Late fee**: per item from the product's effective rental rules (grace, per started hour or day, cap, times quantity). `GET /rentals/:id/return-preview` shows it beforehand. Waiving it at return needs `rentals.manage` and a reason; the charge is still recorded, as `WAIVED`.
- **Return time**: now by default. An earlier time needs `rentals.manage`; a future time is refused.
- **Assets**: condition logged; status changed with an `ASSET_STATUS_CHANGED` movement.
- **Counted stock**: damaged units are held back (`MARK_UNAVAILABLE`), missing units are written off (`WRITE_OFF`). This records what happened and is not refused because later bookings counted on those units — staff must deal with those bookings.
- Allocations are released, the rental becomes `RETURNED` and the booking `COMPLETED`.

An asset that is out past its due time is not offered to new bookings until it is back.

### Charges

`EXTENSION` and `LATE_FEE` are only ever created by the system. `SERVICE`, `DAMAGE` and `MISSING_ITEM` can be added by a manager at any time, including after return. Charges are never edited or deleted; a charge can be waived once, with a reason.

## Rental agreements

The wording is a plain-text template with `{{placeholders}}` (`GET /contract-templates/fields` lists them); lines starting with `# ` are headings. Saving creates the next version and puts it in force; older versions are kept, and each agreement records the version it was made from. A business starts with built-in wording, created the first time it is needed. That wording is a starting point, not legal advice.

`POST /bookings/:id/contracts` renders the wording for the booking into an A4 PDF (pdf-lib, standard fonts; characters those fonts cannot draw are replaced, and money is written as `PHP 1,234.00`), stores it privately, and records its SHA-256. One agreement is in force per booking: issuing again voids the previous one. Replacing an _acknowledged_ agreement needs `replaceAcknowledged: true` and `rentals.manage`.

### Acknowledgment is not a signature

`POST /contracts/:id/acknowledge` records that a member of staff says the customer accepted the agreement: the signer's name, in person or remote, a note, who recorded it, when, from which IP address and browser, and the checksum of the exact PDF. It is evidence of a process, **not an electronic signature**, and the product does not present it as one. `signature_provider` is always `none`; `signature_ref` is where a signing service's envelope id will go when one is integrated. Whether this process is sufficient for a given business is a legal question for that business.

## Files

Nothing in the bucket is public and the API never serves file bytes.

- **Upload**: `POST /documents/uploads` checks permission, owner (booking in one of the caller's branches, or customer), type (JPEG, PNG, WebP, PDF; photographs must be pictures), size (`STORAGE_MAX_UPLOAD_MB`) and the plan's storage limit, then returns a link signed for exactly that content type and length. The browser PUTs the file to storage. `POST /documents/:id/complete` checks that an object of the announced size arrived; otherwise the object is deleted. Unfinished uploads older than an hour are cleared.
- **Download**: `GET /documents/:id/download` checks access, records who asked (`document_downloads`), and returns a link valid for `STORAGE_URL_TTL_SECONDS` (default 120, maximum 900). `GET /documents/:id/downloads` lists the record.
- **Access** follows the owner. A booking's files (agreements, photographs, attachments) need `rentals.read` or `bookings.read` and the booking's branch. A customer's documents need `customers.read`. Anything else answers 404, as if the file did not exist.
- **Keys** are chosen by the server: `<tenant id>/<kind>/<random uuid>`. The file name a user gives is only a label and never part of the key.
- Agreements, and photographs attached to an inspection, cannot be deleted.

What is verified by test: a link works; the same URL without its signature, or with a changed one, gets 403 from storage; an upload with a different content type or length is refused by storage.

Limits to know about: file content is not scanned for malware, and the declared type is not checked against the bytes. A signed link can be used by anyone who has it until it expires, which is why the lifetime is short and each issue is recorded.

### Customer documents

`/customers/:id/documents`: an uploaded file filed under a type (government ID, driver's licence, passport, proof of address, other) with a label, optional expiry date, and at most eight characters of the document number as a reminder. The full number is never stored. A member of staff can mark a document as checked against the original. Removing the record removes the file.

## Permissions

| Permission         | Allows                                                                                                 | Roles (besides owner and admin)       |
| ------------------ | ------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| `rentals.read`     | See rentals, readiness, agreements, wording                                                            | every staff role                      |
| `rentals.process`  | Hand over, take back, inspections, issue and acknowledge agreements                                    | branch manager, rental manager, staff |
| `rentals.manage`   | Extend, add and waive charges, hand over without an agreement, backdate a return, replace an agreement | branch manager, rental manager        |
| `contracts.manage` | Change the agreement wording                                                                           | branch manager, rental manager        |

Branch-restricted members see only rentals, agreements and files of their branches.

## Configuration

`S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE`, `STORAGE_URL_TTL_SECONDS`, `STORAGE_MAX_UPLOAD_MB`. In development and test the bucket is created if missing. In staging and production the bucket must exist, must block public access, and needs a CORS rule allowing `PUT` and `GET` from the web origin with the `Content-Type` header.

## Tests

- `apps/api/src/modules/rentals/domain/contract.spec.ts` — placeholders, money, PDF layout.
- `packages/validation/src/rentals.spec.ts` — request rules.
- `apps/api/test/rentals.integration.spec.ts` — against real PostgreSQL, Redis and object storage: the full lifecycle for all three inventory models, agreements and their links, uploads, storage limit, customer documents, roles, branches, tenant isolation including row-level security, and simultaneous hand-overs.
