# Rental rules and pricing

Phase 5. When something can be rented, and what it costs.

## What is stored

| Concept             | Table              | Notes                                                                                        |
| ------------------- | ------------------ | -------------------------------------------------------------------------------------------- |
| Rate                | `rental_rates`     | The price of one unit of time for a product, optionally for one variant and/or one branch.   |
| Pricing rule        | `pricing_rules`    | A signed percentage that applies at certain times, to certain customers, or to long rentals. |
| Add-on, service fee | `add_ons`          | An extra charge. A mandatory add-on is a service fee and is always charged.                  |
| Discount code       | `discounts`        | A percentage or fixed amount off, with optional window, minimum spend, and usage limit.      |
| Rental rule set     | `rental_rule_sets` | Durations, notice, buffers, deposit, late fee, cancellation tiers, for one scope.            |
| Blackout            | `blackout_dates`   | Local dates on which nothing in scope can be rented.                                         |

All six tables carry `tenant_id`, have forced row-level security, and use composite foreign keys, so a rate cannot point at another tenant's product even if the row's own `tenant_id` is right.

Tax is not a table: the rate and whether prices include it come from the business settings (`business_settings.tax_rate`, `tax_inclusive`), which already existed. Holidays also come from the business settings.

## Rates

Units are exact lengths, not calendar periods: `HALF_HOUR` 30 min, `HOUR` 60 min, `DAY` 24 h, `WEEK` 7 days, `MONTH` 30 days. `FIXED` is one price for the booking whatever its length.

A rate may carry **tiers**: "from 3 units, 450 each". The tier reached applies to every unit of that rate, not only the units above the threshold.

**Which rates apply.** A product can have rates for all variants and branches, for one branch, for one variant, or for one variant at one branch. The most specific group that has any rate is used _as a whole_; groups are never mixed. So a branch that overrides the day rate must also list its hour rate if it wants one.

`PUT /products/:id/rates` replaces the product's whole set in one transaction and writes one audit entry with the new figures.

## The pricing engine

`apps/api/src/modules/pricing/domain/pricing-engine.ts` — a pure function. It has no clock, no database access, and no randomness, so the same input always gives the same breakdown. Amounts are `Decimal` throughout; there is no floating-point arithmetic.

| Step | What             | How                                                                                                                      |
| ---- | ---------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 1    | Base amount      | Duration split into rate units (below) × quantity                                                                        |
| 2    | Time adjustments | Each time rule × the share of the rental it covers                                                                       |
| 3    | Subtotal         | Base + adjustments, never below zero                                                                                     |
| 4    | Discounts        | Long-term rule, customer-group rule, discount code. Each is computed on the subtotal; together they never exceed it.     |
| 5    | Add-ons and fees | Flat, per started hour, per started day, or a percentage of the rental charge after discounts                            |
| 6    | Tax              | On steps 3–5. Exclusive: added on top. Inclusive: reported as the tax contained in the price.                            |
| 7    | Deposit          | Fixed amount × quantity, or a percentage of the charges. Held, not earned: never taxed, never part of the charges total. |

Every line is rounded half-up to two places when it is produced, and each total is the sum of the rounded lines above it. A unit test checks that every breakdown adds up to the centavo.

### Splitting a duration

The duration in minutes is rounded up to whole minutes, then split largest unit first. A started unit is charged in full. At each unit the engine compares two ways of charging the remainder and takes the cheaper: pass it down to smaller units, or round up to one more of this unit.

| Rental  | Rates                               | Charged as                | Base   |
| ------- | ----------------------------------- | ------------------------- | ------ |
| 3 h     | hour 200                            | 3 hours                   | 600    |
| 2 h 30  | hour 200, half hour 120             | 2 hours + 1 half hour     | 520    |
| 10 days | day 1,000, week 5,000               | 1 week + 3 days           | 8,000  |
| 6 days  | day 1,000, week 5,000               | 1 week (cheaper than 6 d) | 5,000  |
| 45 days | day 1,000, week 6,000, month 20,000 | 1 month + 2 weeks + 1 day | 33,000 |

### Pricing rules

| Type        | Applies to                                               | Conditions                                    |
| ----------- | -------------------------------------------------------- | --------------------------------------------- |
| `PEAK`      | The part of the rental inside a daily time window        | `startTime`, `endTime`, optional `daysOfWeek` |
| `OFF_PEAK`  | Same, normally with a negative percentage                | Same                                          |
| `WEEKEND`   | Whole days                                               | `daysOfWeek` (default Saturday and Sunday)    |
| `HOLIDAY`   | Whole days that are business holidays at the branch      | None                                          |
| `SEASONAL`  | Whole days between two dates, both included              | `startDate`, `endDate`                        |
| `CUSTOMER`  | The whole rental, for one customer group (discount only) | `customerTag`                                 |
| `LONG_TERM` | The whole rental, from a minimum length (discount only)  | `minDurationMinutes`                          |

A rule may be limited to a category (including its subcategories) or a product, and to a branch. Branch-specific pricing is therefore either a branch rate or a branch rule.

**Time rules never stack.** For every moment of the rental exactly one time rule applies: the one with the highest priority, then by type (holiday, seasonal, weekend, peak, off-peak), then by id. The adjustment is `base × covered time ÷ total time × percent`. This also applies to fixed prices.

**Whole-rental discounts.** At most one long-term rule applies (highest priority, then the longest threshold reached) and at most one customer-group rule. They and the discount code are each computed on the subtotal and added up; they do not compound.

Windows and dates are evaluated in the branch's timezone when it has one, otherwise the business timezone, including across daylight-saving changes (unit-tested with a 23-hour day).

### Discount codes

A quote never uses a code up; `used_count` will be raised when a booking is confirmed (Phase 6). A code that cannot be applied does not fail the quote: the price is returned without it and `discountCodeMessage` says why. Unknown and switched-off codes give the same message, and quotes are rate-limited per user, so codes cannot be discovered by guessing. Listing codes needs `pricing.manage`. A used code cannot be deleted, only deactivated.

## Rental rules

A rule set exists for the business (no category, no product), for a category, or for a product. Every field may be empty. The effective rules for a product take each field from the first set that has it:

product → its category → the parent category → the business → platform default

| Field                                      | Platform default       | Used by                                 |
| ------------------------------------------ | ---------------------- | --------------------------------------- |
| Shortest / longest rental, step            | 30 min / none / 30 min | Period check                            |
| Notice before the start, furthest ahead    | 0 / none               | Period check                            |
| Preparation, cleaning, return buffer       | 0                      | Blocked window (availability, Phase 6)  |
| Only within business hours                 | No                     | Period check                            |
| Deposit type and value                     | None                   | Pricing engine, step 7                  |
| Late fee: grace, per hour/day, amount, cap | None                   | `lateFee()` (check-in, Phase 7)         |
| Cancellation refund tiers                  | No refund              | `cancellationRefundPercent()` (Phase 6) |
| Extensions allowed                         | Yes                    | Extension requests (Phase 7)            |

`checkPeriod` returns every rule a requested period breaks: `END_BEFORE_START`, `TOO_SHORT`, `TOO_LONG`, `NOT_ON_STEP`, `TOO_SOON`, `TOO_FAR_AHEAD`, `OUTSIDE_BUSINESS_HOURS`, `ON_HOLIDAY`, `BLACKED_OUT`. With "only within business hours" on, pick-up and return must both fall inside opening hours on days that are open and not holidays; the days in between do not matter.

The late-fee and cancellation calculators are implemented and unit-tested now because their policy is configured here. Nothing calls them until rentals and cancellations exist.

## Quotes

`POST /quotes` prices one rental line and checks it against the rental rules. It reads only.

```json
{
  "productId": "…",
  "variantId": null,
  "branchId": "…",
  "start": "2027-03-01T09:00:00+08:00",
  "end": "2027-03-01T12:00:00+08:00",
  "quantity": 1,
  "addOns": [{ "addOnId": "…", "quantity": 2 }],
  "discountCode": "SAVE10",
  "customerTag": "member"
}
```

The response carries the full breakdown (base rate, duration, subtotal, discounts, add-ons, service fees, taxes, deposit, total payable), the `issues` a booking would be refused for, the window the rental would block in the calendar including buffers, and the timezone used. Rule problems do not suppress the price, so staff can see both. A product with no applicable rate returns `422 NO_RATE`.

`PricingSnapshot` (in `@rentflow/types`) is the shape that will be stored with a confirmed booking so its price never changes when rates do. `QuoteService.quoteIn` exists so booking can price inside its own transaction.

## Endpoints

| Method and path                                                                       | Permission    |
| ------------------------------------------------------------------------------------- | ------------- |
| `GET`, `PUT /products/:id/rates`                                                      | read / manage |
| `GET`, `POST /pricing-rules`, `PUT`, `DELETE /pricing-rules/:id`                      | read / manage |
| `GET`, `POST /add-ons`, `PUT`, `DELETE /add-ons/:id`                                  | read / manage |
| `GET`, `POST /discount-codes`, `PUT`, `DELETE /discount-codes/:id`                    | manage        |
| `GET`, `PUT /rental-rules`, `GET /rental-rules/effective`, `DELETE /rental-rules/:id` | read / manage |
| `GET`, `POST /blackout-dates`, `DELETE /blackout-dates/:id`                           | read / manage |
| `POST /quotes`                                                                        | read          |

Permissions are `pricing.read` and `pricing.manage`. Owners and administrators have both; every other staff role and the accountant have `pricing.read`.

**Branch restriction.** A member limited to certain branches can read all pricing and quote for their branches. They can create, change, and delete pricing rules and blackouts that belong to one of their branches, and nothing that applies to every branch: rates, add-ons, discount codes, and rule sets are refused with 403.

Every change writes an audit entry (`pricing.*`).

## Known limits

- **Customer groups are free text.** `customerTag` on a staff quote is supplied by staff. Bookings, and quotes in the customer portal, read the group from the customer record; the public quote endpoint drops the field.
- **Month means 30 days.** Calendar-month billing (the 15th to the 15th) is not modelled.
- **Peak windows cannot cross midnight.** Use two rules.
- **One tax rate per business.** Per-category tax and tax-exempt add-ons are not modelled.
- **The split is "largest unit first with round-up", not a global optimum.** It can miss a cheaper mix that skips a unit entirely; in exchange it is easy to explain to a customer.
- **Mandatory fees are charged once per quote**, not per unit rented.
- **Multi-item quotes** (several products in one booking) are composed in Phase 6 from one quote per line.
