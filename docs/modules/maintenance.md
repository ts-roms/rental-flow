# Maintenance

Phase 10. Records problems with units, plans and tracks the work that fixes or looks after them, keeps a unit out of booking while work needs it, and raises routine work on a schedule.

Code: `apps/api/src/modules/maintenance`, `packages/database/src/maintenance/schedules.ts` (shared with the worker). Shared types: `packages/types/src/maintenance.ts`. Request rules: `packages/validation/src/maintenance.ts`. Screens: `apps/web/src/app/app/maintenance`, plus a Maintenance card on the asset and resource pages and a "Raise maintenance request" action on damage found at a return.

Maintenance covers **serialized assets** and **bookable resources**. Quantity-based stock has no individual units to take out of service; adjust its count in Inventory instead.

## What is not here yet

- **Maintenance of quantity-based stock**, and **spare-part stock** (a cost line is free text and an amount).
- **Charging a customer from a work order.** Costs are the business's own expense. Damage charges to customers stay in the rental and payment screens.
- **Usage-based schedules** (every 5,000 km, every 100 hours). Schedules are by days only.
- **A page for one request or one schedule.** They are lists; a work order has its own page.
- **Changing an asset's status by hand while it is booked** is still allowed in Inventory. Hand-over refuses a unit that is not in service, and a work order lists the bookings that need the unit back, but nothing moves those bookings automatically.

## Requests and work orders

A **request** (`MR-000001`) says something is wrong: raised by hand for a unit, or from a damage report (once per report). A **work order** (`WO-000001`) is the work itself: type (repair, preventive, inspection, cleaning), priority, planned start and end, an optional assignee, and whether it takes the unit out of service. A request with open work is `IN_PROGRESS` and is resolved when its work is completed.

| Step     | What happens                                                                                                                                                                                                                              |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plan     | Out-of-service work reserves the unit for the planned time with a `BLOCK` allocation, inside the same lock bookings use. If the unit is booked then, the answer is `409 MAINTENANCE_UNIT_BOOKED` naming the booking, and nothing is saved |
| Start    | The unit's status becomes `MAINTENANCE` (the status before is remembered) and the block is stretched to start now. Refused if a booking falls inside the stretched time, or if other work already holds the unit                          |
| Complete | Outcome `RETURNED_TO_SERVICE`, `STILL_OUT_OF_SERVICE` or `RETIRED` (assets only). The block is released, the condition can be recorded, the request and its damage report are resolved, and a schedule moves to its next round            |
| Cancel   | Needs a reason. The block is released, the unit goes back to the status it had, the request reopens                                                                                                                                       |

Work that does not take the unit out of service never touches bookings or the unit's status.

## Why an asset under maintenance cannot be allocated

Three independent guards, all on the server:

1. The `BLOCK` allocation shares the exclusion constraint and row locks with booking allocations, so two transactions cannot give the same time to a booking and to maintenance.
2. Allocation only considers assets whose status is `AVAILABLE` and resources that are `ACTIVE`; a unit in `MAINTENANCE`, `DAMAGED`, `LOST` or `RETIRED` is never chosen.
3. Hand-over (check-out) refuses a booking whose unit is not in service, so a unit that went out of service after it was booked is not handed to a customer.

A partial unique index allows one open out-of-service work order per unit.

## Preventive schedules

A schedule belongs to one unit: a title, instructions, an interval in days, a duration, how many days ahead to raise the work, and the next due date. The worker runs `raiseDueWorkOrders` every hour; staff can also raise one by hand. One schedule has at most one open work order (a partial unique index), so a repeated run changes nothing.

If the unit is booked at the planned time, the work order is still raised but **without** a reservation (`notReserved`). The screens show a warning; moving the order to a free time reserves it. Completing the work sets "last done" to the local day and the next due date one interval later; cancelling skips to the next round.

## Costs, photographs, history

- **Costs**: labour, parts, outside service, other; exact decimal amounts, in the business currency. The unit's history and the overview total them.
- **Photographs**: before and after, JPEG, PNG or WebP, up to 20 per work order. Stored privately like other documents, counted against the storage limit, opened only through short-lived signed links, each opening recorded. They are not reachable through the booking document routes.
- **History** per unit: its work orders, total cost and total downtime. Status changes made by maintenance are written to the asset's movement history like changes made by hand.

## Who may do what

`maintenance.read` to look, `maintenance.manage` for every change. Owners and admins have both; branch, rental and inventory managers have both; staff may look. Everything is limited to the caller's business and, for people restricted to branches, to those branches. An assignee must be an active member of the business. Assigning work to someone else raises the `maintenance.assigned` notification (see [notifications](notifications.md)).

## Tests

`apps/api/test/maintenance.integration.spec.ts` (10 tests): the full request-to-completion flow with bookings refused during the work, refusal to take a booked unit out of service, cancel and restore, retire and still-out-of-service, damage report to request, schedules (raised once, advanced, raised while booked), a court under maintenance refused at hand-over, photographs, and business, branch and permission boundaries.
