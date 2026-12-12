# Customers, availability, and bookings

Phase 6. Who rents, what is free, and how a booking takes and gives back units.

## What is stored

| Concept        | Table                    | Notes                                                                                            |
| -------------- | ------------------------ | ------------------------------------------------------------------------------------------------ |
| Customer       | `customers`              | A person or company. Minimal for now: names, email, phone, customer group, status, notes.        |
| Booking        | `bookings`               | One customer, one branch, one period, a status, and totals. `reference` is unique per business.  |
| Booking line   | `booking_items`          | One product (and variant) with a quantity and the price fixed at booking time.                   |
| Allocation     | `booking_allocations`    | The unit a line holds and for how long: one asset, one resource, or a quantity of counted stock. |
| Blocked time   | `booking_allocations`    | Kind `BLOCK`: an asset or resource taken out of booking for a period, with a reason. No booking. |
| Status history | `booking_status_history` | Every status change, who made it, and why. Only ever added to by the application.                |
| Internal note  | `booking_notes`          | Notes by staff, never shown to the customer.                                                     |

All six tables carry `tenant_id`, have forced row-level security, and use composite foreign keys.

## Statuses

```
PENDING ──► CONFIRMED ──► CHECKED_OUT ──► COMPLETED      (the last two arrive with Phase 7)
   │            │
   │            ├──► CANCELLED
   │            └──► NO_SHOW        (only after the start time)
   ├──► REJECTED
   ├──► CANCELLED
   └──► EXPIRED                      (automatic)
```

PENDING and CONFIRMED bookings hold their units. Every other closed status releases them in the same transaction as the status change. `DRAFT` exists in the enum but nothing creates it yet.

A pending booking expires when its hold runs out (`hold_expires_at`, optional, set with `holdMinutes`) or when its end time passes unconfirmed. Expiry is one SQL statement (`expireBookingHolds` in `@rentflow/database`) that closes the bookings, releases their allocations, and writes history. It runs in two places: the worker runs it every minute for all businesses, and the API runs it for the current business before any availability read or booking write, so an expired hold never blocks anyone even if the worker is down.

## How double booking is prevented

Three layers, all on the server:

1. **Serialising requests.** Allocation first locks every asset or resource row of the product at the branch (`ORDER BY id FOR UPDATE`), or the `inventory_balances` row for counted stock. Two requests for the same product at the same branch therefore run one after the other. Lines are allocated in product order so two multi-item bookings cannot deadlock.
2. **Checking inside the lock.** For assets and resources: a unit is free if no active allocation overlaps the blocked window. For counted stock: the peak number of units in use at any instant of the window, plus the quantity asked for, must not exceed the rentable quantity.
3. **The database.** Two exclusion constraints make overlapping active allocations of one asset or one resource impossible whatever the application does:

   ```sql
   EXCLUDE USING gist (tenant_id WITH =, asset_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
     WHERE (active AND asset_id IS NOT NULL)
   ```

   A violation (SQLSTATE 23P01) is mapped to the same `409 NOT_AVAILABLE`. Counted stock cannot have such a constraint (overlap is allowed up to the quantity held), so it relies on the row lock.

Periods are half-open: a booking ending at 17:00 and one starting at 17:00 do not overlap.

**The blocked window** is wider than the rental: it starts earlier by the preparation time and ends later by the cleaning and return buffers from the rental rules. The allocation stores the blocked window; the booking stores the rental period.

Tested by firing eight simultaneous requests at one asset, one court slot, and five units of stock (two each): exactly 1, 1 and 2 succeed, the rest get 409, and no failed attempt leaves anything behind. See `apps/api/test/bookings.integration.spec.ts`, "simultaneous requests".

## Creating a booking

`POST /bookings` (permission `bookings.create`):

- The business comes from the session. The customer, branch, products, variants, units and add-ons are all looked up inside that business; anything from another business is reported as not found on its field.
- One period for the whole booking. Each product may appear once.
- Each line is priced by the Phase 5 engine. The **customer group comes from the customer record**, never from the request. The full quote is stored on the line as `pricing_snapshot` (`{ version, quotedAt, quote }`); the line and booking totals are sums of those. Changing a rate later does not change a booking.
- Rental rules (shortest rental, notice, blackout dates, business hours …) are enforced: a broken rule answers `422 RULES_BROKEN` with one detail per rule at `items.N`. `overrideRules: true` skips them and is recorded in the history.
- A resource with a weekly schedule must be booked inside one opening window, starting on a slot boundary, for whole slots. This is also skipped by `overrideRules`.
- Staff may pick specific units (`unitIds`, as many as the quantity). Otherwise free units are chosen in a stable order. Assets that are not `AVAILABLE` operationally, or are retired, are never offered.
- Creating as `CONFIRMED`, and `overrideRules`, need `bookings.manage`.
- `repeat: { every: 'DAY' | 'WEEK', count }` creates that many separate bookings sharing a `recurrence_id`, at the same local time each day or week. All of them are created or none is: the error says which one could not be placed.
- The plan's monthly booking limit is checked first and counts the whole series.

Staff create bookings on the `STAFF` and `WALK_IN` channels. The customer portal creates `ONLINE` bookings through the same service, always `PENDING` with a hold (see [the public site and customer portal](customers.md)). `API` is not built.

## Changing a booking

| Action     | Route                           | Permission        | Notes                                                                                    |
| ---------- | ------------------------------- | ----------------- | ---------------------------------------------------------------------------------------- |
| Confirm    | `POST /bookings/:id/confirm`    | `bookings.manage` | Clears the hold. Counts the discount code (below).                                       |
| Reject     | `POST /bookings/:id/reject`     | `bookings.manage` | Pending only. Releases units.                                                            |
| Cancel     | `POST /bookings/:id/cancel`     | `bookings.manage` | Pending or confirmed. Releases units.                                                    |
| No-show    | `POST /bookings/:id/no-show`    | `bookings.manage` | Confirmed, after the start time. Releases units.                                         |
| Reschedule | `POST /bookings/:id/reschedule` | `bookings.manage` | Pending or confirmed. Prices again at today's prices, keeps the same units where it can. |
| Add note   | `POST /bookings/:id/notes`      | `bookings.create` |                                                                                          |

Every action locks the booking row first, so two people acting at once get one success and one `409 INVALID_STATUS`. An action that does not fit the current status is always 409, never silently ignored. `BookingDetail.actions` tells the screen which actions the signed-in person may take now.

Rescheduling releases the booking's allocations and allocates the new period in one transaction. If the new period is not free the whole change rolls back and the booking is untouched.

**Discount codes.** A code is checked when the booking is priced, but its `used_count` is raised only on confirmation, in one statement that refuses to pass `max_uses`. If two pending bookings hold the last use, the first to be confirmed gets it and the second is refused with an explanation. A confirmed booking keeps its code when rescheduled even if the code has since run out. A use is not given back when a booking is cancelled.

## Availability

| Route                           | Returns                                                                                             |
| ------------------------------- | --------------------------------------------------------------------------------------------------- |
| `GET /availability`             | For a product, branch and period: units in total, units free, whether the quantity fits, each unit. |
| `GET /availability/slots`       | For a resource product and a local date: every slot of every resource with a free flag.             |
| `GET /availability/timeline`    | For a branch and up to 93 days: one row per resource, asset and stock line with what occupies it.   |
| `GET/POST /availability/blocks` | Blocked time. `DELETE /availability/blocks/:id` frees it.                                           |

All of these use the same queries as allocation, so what the screen shows is what a booking would get. They are advisory all the same: only the booking request itself decides.

A block cannot be placed over an existing booking of that unit (409).

## Effects on inventory

- Counted stock cannot be reduced (written off, adjusted down, held back, transferred out) below the peak that current and future bookings need.
- An asset with a current or upcoming booking cannot be retired or transferred to another branch.
- A resource that has ever been allocated cannot be deleted.

## Branch restrictions

A member limited to certain branches sees and changes only the bookings, timeline and blocks of those branches; another branch's booking answers 404. Customers belong to the business, not to a branch.

## Calendar

The Calendar page shows one branch at a time, in the branch's time zone.

- **Month, Week and Day** sit in one switch. Month shows six weeks, at most three bookings a day; "+n more" and the day number open that day. Week (Sunday to Saturday) and Day lay bookings out hour by hour. Bookings that overlap share the width, and those running over more than one day are drawn as bars across the top. A red line marks the time now. The hour grid opens at 7:00, or earlier if something starts earlier.
- **By unit** is the earlier day timeline: one row per asset, resource and stock line. **Blocked time** lists and adds time taken out of booking.
- The side panel has **New booking**, a small month to jump to any day, the branch, and a status filter. The filter hides pending, confirmed, out on rent, or completed and draft bookings; cancelled, rejected, expired and no-show bookings are hidden unless asked for. The view, day, branch and filter are kept in the address, so a link opens the same calendar.
- Those who may manage bookings can add on a day from the **+** beside it, or by clicking an empty part of the day in Week or Day.

## Not built yet

| Item                                                 | Planned                                                                             |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Waitlist                                             | Not scheduled; refused periods are simply refused                                   |
| Booking attachments                                  | Phase 7 (needs file storage)                                                        |
| Extending a rental that is already checked out       | Phase 7                                                                             |
| API bookings                                         | Online bookings were built in Phase 9; the API channel is not scheduled             |
| Cancellation refund calculation applied to money     | Phase 8                                                                             |
| Customer addresses, documents, verification          | Phase 7 and 9                                                                       |
| Booking-level category attributes                    | Phase 7                                                                             |
| Different periods per line in one booking            | Not planned; use two bookings                                                       |
| Staff slots view marking holidays and blackout dates | The public slots view (Phase 9) reports a closed day; the staff view still does not |
| Database-level append-only guard on status history   | Phase 12 hardening                                                                  |
