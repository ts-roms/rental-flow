# Public site and customer portal

Phase 9. Gives every business a public booking site at `/<business-address>`, lets people sign up as its customers and book online, and gives each customer an account area with their own bookings, money, papers and requests.

Code: `apps/api/src/modules/storefront`. Shared types: `packages/types/src/storefront.ts`. Request rules: `packages/validation/src/storefront.ts`. Screens: `apps/web/src/app/[slug]` (public site and account) and `apps/web/src/app/app/storefront`, `apps/web/src/app/app/requests` (staff).

This module holds no booking, pricing or payment rules of its own. It decides who is asking and what they may see, then calls the same services staff use. An online booking is therefore priced, checked for availability and allocated by exactly the code that handles a staff booking.

## What is not here yet

- **Instant confirmation.** Every online booking is created `PENDING` and holds its units until the business confirms it or the hold runs out. A setting to confirm automatically (with or without payment) is not built.
- **A real payment gateway.** "Pay online" works end to end against the stand-in gateway only. With no gateway configured, the customer is shown the business's own payment instructions. See [payments](payments.md).
- **Waitlist.** A full period is refused; nobody is told when it frees up.
- **Text-message notifications.** Customers get emails and in-app messages about bookings, payments, returns and answers (see [notifications](notifications.md)); text messages need a provider that is not connected yet.
- **Customers uploading identity documents, and acknowledging an agreement remotely.** Both remain desk tasks.
- **The API booking channel**, guest checkout without an account, saved carts, reviews, and a sitemap.
- **Sign-in on a custom domain.** See [Custom domains](#custom-domains).
- **Acting on a request automatically.** A request to cancel, move or extend changes nothing by itself; staff do it with the usual tools and answer.

## Who is asking

Staff requests take their business from the session. A visitor has no session with the business, so the business comes from the address:

- `StoreAccess.resolve(slug)` finds the tenant by its unique address and answers `404 STORE_NOT_FOUND` unless the tenant is `ACTIVE` **and** has switched its site on. An unknown address, a suspended business and a site that is off are indistinguishable.
- Every query after that runs inside the tenant transaction (`TenantDb.runAs(store.id, …)`), under row-level security, as an actor with **no permissions** and no branch restriction (`StoreAccess.run`). Anything a service guards with a permission stays out of reach.
- Nothing in a request body, query or header is ever used to choose the business. A product, branch or booking id from another business is not found.

The address is public routing, not authorisation. What a visitor may see is limited to what the public endpoints return; what a customer may see is limited to rows carrying their own customer id.

## What visitors see

| Endpoint                                 | Returns                                                                              |
| ---------------------------------------- | ------------------------------------------------------------------------------------ |
| `GET /store/:slug`                       | Name, wording, contact, hours, policies, branches, categories, logo and banner paths |
| `GET /store/:slug/products`              | Active products in active categories: search, category, branch, sort, pages          |
| `GET /store/:slug/products/:productSlug` | Description, product attributes, variants, pictures, prices, add-ons, rules          |
| `GET /store/:slug/availability`          | Whether a period can be booked, and the reasons if not                               |
| `GET /store/:slug/calendar`              | One month, each day `FREE`, `LIMITED`, `FULL`, `CLOSED` or `PAST`                    |
| `GET /store/:slug/slots`                 | The slots of one day for a court, room or similar                                    |
| `POST /store/:slug/quote`                | A price breakdown. Changes nothing                                                   |
| `GET /store/:slug/images/:id`            | Redirects to a short-lived link for a published picture                              |
| `POST /store/:slug/register`             | Creates a customer account and signs in                                              |
| `GET /store-domains/resolve?host=`       | Which business a verified custom domain belongs to                                   |

Kept back from visitors: unit tags and serial numbers, exact stock (the number available is capped at what was asked for or five, whichever is more), who booked what, staff names, the reason a date is blocked, and replacement values.

A public quote never applies customer-specific pricing. The customer group comes from the customer record of the person signed in (`POST /portal/:slug/quote`); a `customerTag` in a request is dropped by the schema.

Every public endpoint is rate-limited per IP address. The month calendar is the most expensive read (about three queries per day for products that are not bookable resources) and has the tightest limit.

## Customer accounts

A person has **one sign-in for the whole service** (`users`) and a **separate customer record with each business** (`customers.user_id`, unique per business). A business sees only its own record. Customers sign in through the same `/auth/login` as everyone else; their session has no business and no permissions, so every staff endpoint answers `403`.

### The claim rule

A business may already hold a customer record under an email address, with bookings and documents attached, before that person ever signs up. Handing that record to whoever types the address into a sign-up form would expose a stranger's history. So:

- Signing up with an address the business does **not** know creates the customer record at once.
- Signing up with an address the business **does** know creates only the sign-in. The account sees nothing (`join: VERIFY_EMAIL`) until it has confirmed the address by the emailed link; then `POST /portal/:slug/join` links the existing record.
- A person who already has a sign-in (from another business) joins with `POST /portal/:slug/join`, which creates a new record or, with a confirmed address, links the one held.

Booking also needs a confirmed address, so an unconfirmed account can browse and price but not hold units.

### What a customer can do

All under `/portal/:slug`, signed in. Every handler starts from the customer record of the signed-in person and filters by it; a booking, payment, document or request that belongs to someone else is answered exactly as one that does not exist.

| Area     | Endpoints                                                                                                                                    |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Account  | `GET session`, `POST join`, `POST resend-verification`, `PUT profile`, `POST/PUT/DELETE addresses`                                           |
| Bookings | `GET dashboard`, `GET bookings` (all, upcoming, active, past), `GET bookings/:id`, `POST quote`, `POST bookings`, `POST bookings/:id/cancel` |
| Money    | `POST bookings/:id/pay` (needs `Idempotency-Key`), `POST payments/:id/receipt`                                                               |
| Papers   | `POST documents/:id/download` — agreements and receipts of the customer's own bookings only; each link is recorded                           |
| Requests | `GET requests`, `POST requests`, `POST requests/:id/withdraw`                                                                                |

A booking as the customer sees it has no unit tags, staff names or internal notes.

## Booking online

`POST /portal/:slug/bookings` accepts a branch, a period, products with quantities and add-ons, a discount code, a note, and acceptance of the policies. The schema is strict: `status`, `channel`, `holdMinutes`, `overrideRules`, `customerId` and particular units are refused or dropped.

Before anything is created:

1. The business must be taking online bookings and have a usable subscription (`409 ONLINE_BOOKING_OFF`).
2. The customer must not be blocked (`403 CUSTOMER_BLOCKED`) and must have a confirmed email (`403 EMAIL_NOT_VERIFIED`).
3. The start must not have passed, and every product must still be on offer.
4. At most five bookings may be waiting for an answer (`409 TOO_MANY_PENDING`).
5. **One at a time.** A short Redis lock per customer lets one request through; a second identical request within two minutes is answered with the booking the first one made. A form sent twice makes one booking.

Then `BookingsService.create` runs as for staff, with `channel: ONLINE`, `status: PENDING`, and a hold of `online_hold_minutes` (24 hours by default, 15 minutes to 7 days). Rental rules, availability, the exclusion constraints and the monthly booking limit of the plan all apply unchanged.

Staff see the booking among pending bookings, marked as made online, and confirm, take payment, issue the agreement and hand over as usual. An unconfirmed booking expires when its hold runs out and releases its units.

A customer can cancel a booking only while it is `PENDING`. After confirmation it takes a request.

### Paying online

`POST /portal/:slug/bookings/:id/pay` starts a gateway payment for everything the booking still owes, once the booking is confirmed. A second click returns the checkout already open. The payment counts only when the gateway's signed notification says so; nothing in the portal marks anything as paid. With no gateway configured the action is not offered and the page shows the business's payment instructions.

## Requests

`customer_requests`: `CANCELLATION`, `RESCHEDULE`, `EXTENSION` (each about a booking of the customer's own, in a status where it makes sense) or `SUPPORT` (a question, with or without a booking).

- One open request of each type per booking (partial unique index).
- Staff read them at `GET /customer-requests` (`bookings.read`; someone limited to branches sees requests about bookings at those branches, and all general questions) and answer with `POST /customer-requests/:id/answer` (`bookings.manage`): `RESOLVED` or `DECLINED`, with a reply the customer sees.
- Answering records the answer only. Staff cancel, move or extend the booking first, with the tools that check availability and price.
- The customer can withdraw a request that has not been answered. Who answered is not shown to the customer.

## Pictures

`store_images`: one logo and one banner per business, up to eight pictures per product. PNG, JPEG or WebP, at most 5 MB.

Upload mirrors documents: `POST /storefront/images` reserves a place and returns a signed `PUT` link bound to the announced type and size; `POST /storefront/images/:id/complete` checks what arrived and publishes it. A new logo or banner replaces the old one. The logo and banner need `settings.manage`; product pictures need `catalog.manage`.

The bucket stays private. `GET /store/:slug/images/:id` checks that the picture is published and belongs to that business, then redirects to a short-lived signed link. Pictures count towards the plan's storage limit.

## Custom domains

`tenant_domains`, behind the `custom_domain` plan feature, at most five per business.

1. The business adds a domain and is given a DNS record: `TXT _rentflow-verify.<domain>` = `rentflow-verify=<token>`.
2. `POST /storefront/domains/:id/verify` looks the record up. Only an exact match verifies the domain; a domain that later stops proving control stops being served at the next check.
3. The web application asks `GET /store-domains/resolve?host=` for requests arriving on a host that is not its own, and serves that business's site. An unverified domain, a business whose site is off, and a plan without the feature all resolve to nothing.

A domain belongs to one business (`409 DOMAIN_TAKEN`). Addresses of the service itself are refused.

Still needed outside the application: the domain must be pointed at the web host, with a certificate for it. **Known limitation:** the API is on its own origin and the session lives in cookies for that origin, so browsing works on a custom domain but signing in does not unless the API is reachable on the same site (for example `api.<domain>` behind the same proxy). Until that is set up, sign-in and the account area should be used at the service's own address.

## Settings

`GET/PUT /storefront/settings` (`settings.read` / `settings.manage`): site on or off, tagline, about text, online booking on or off, hold time for unconfirmed online bookings, and payment instructions shown to customers. The response includes a readiness checklist (active products, prices, contact details, policies, logo). The site is off for every business until switched on.

## Tests

`apps/api/test/storefront.integration.spec.ts` (25 tests, real database, Redis and object storage; DNS is the only stand-in):

- A site that is off, a suspended business and an unknown address all answer 404; the account area needs a sign-in and no staff role opens it.
- The catalogue shows active, priced products only and nothing internal; one business's products are not reachable through another's address.
- Availability, month calendar, slots and quotes; the customer group is taken from the record only.
- Sign-up, the claim rule, one sign-in as a customer of two businesses, own details and addresses.
- An online booking carried through by staff: confirm, payment, agreement, hand-over; the customer's view at each step; agreement and receipt downloads recorded.
- A form sent twice makes one booking; a full period, staff-only fields, past dates and withdrawn products are refused; blocked customers, online booking switched off and too many waiting bookings are refused.
- **A customer sees only their own records**: another customer of the same business, and a customer of another business, get 404 (or 403 where they have no record) for bookings, payments, receipts, agreements and requests.
- Requests from customer to staff and back; pictures; custom domains including loss of the DNS record and of the plan feature.

Unit tests: `apps/api/src/modules/storefront/domain/storefront.spec.ts`, `packages/validation/src/storefront.spec.ts`.
