# API reference

Every HTTP route the API serves, taken from the controllers under `apps/api/src/modules/**/http/*.controller.ts`. The tables were generated from the decorators on each handler (304 routes in 46 controller classes, counted by a script over the controller sources on 2026-12-10) and the purpose column is each handler's `@ApiOperation` summary. Request and response shapes are not repeated here: they are the Zod schemas in `packages/validation` and the types in `packages/types`, and the typed client in `packages/sdk/src/client.ts` is the only caller the web app uses.

For sessions, cookies and the sign-in flow see [authentication](authentication.md). For what each area does see the [module documents](../modules/).

## Conventions

### Base path and versioning

All routes are under `/api/v1` (global prefix `api`, URI versioning with default version `1`; `apps/api/src/app.setup.ts`). The paths in the tables below omit that prefix. The two health probes are the exception: they are unversioned and outside the prefix, at `/health/live` and `/health/ready`.

### Live OpenAPI document

Swagger UI is mounted at `/api/docs` by `setupOpenApi` in `apps/api/src/app.setup.ts`, with cookie authentication (`rf_access`) declared. `apps/api/src/main.ts` mounts it only when `NODE_ENV` is not `production`. Most handlers declare a tag and a summary only; response schemas are declared for the health probes (`apps/api/src/common/http/openapi.ts` converts a Zod schema to OpenAPI) and not for the rest, so the live document lists every route but does not describe most bodies.

### Success envelope

Every JSON response is wrapped by `ResponseEnvelopeInterceptor` (`apps/api/src/common/http/response-envelope.interceptor.ts`):

```json
{ "data": {}, "meta": {} }
```

`meta` is present only when the handler returns one, which list endpoints do: `meta.pagination` is `{ page, pageSize, total, totalPages }`. A handler that returns nothing answers `{ "data": null }`, or no body when it declares `204`. Three kinds of response are not wrapped: `GET /reports/export` writes a `text/csv` attachment directly, `GET /store/:slug/images/:id` answers with a `302` redirect, and error responses use the error shape below. The product and asset exports return CSV as text inside the envelope.

### Error shape

Errors are produced by `AllExceptionsFilter` (`apps/api/src/common/http/all-exceptions.filter.ts`):

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "The request is invalid.",
    "details": [{ "path": "email", "code": "invalid_format", "message": "Enter a valid email" }],
    "requestId": "…"
  }
}
```

`details` appears for validation failures (one entry per Zod issue) and a few domain errors. `requestId` matches the `X-Request-Id` response header; a caller may supply its own `X-Request-Id` (8 to 64 characters of `A-Z a-z 0-9 . _ -`), otherwise one is generated. Unknown errors answer `500 INTERNAL_ERROR` with a generic message; internal messages are logged, not returned.

Codes are stable strings; clients branch on them, not on messages. They are defined in `packages/types/src`:

| Source                         | Codes                                                                                                                                                                                                                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| General (`api.ts`)             | `BAD_REQUEST` 400, `UNAUTHENTICATED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `CONFLICT` 409, `VALIDATION_FAILED` 422, `RATE_LIMITED` 429, `SERVICE_UNAVAILABLE` 503, `INTERNAL_ERROR` 500                                                                                                 |
| Authentication (`auth.ts`)     | `INVALID_CREDENTIALS`, `SESSION_EXPIRED`, `REFRESH_TOKEN_REUSED`, `REFRESH_IN_PROGRESS`, `CSRF_FAILED`, `ORIGIN_NOT_ALLOWED`, `EMAIL_TAKEN`, `TOKEN_INVALID`, `TENANT_UNAVAILABLE`, `NO_TENANT_CONTEXT`, `PERMISSION_DENIED`, `CANNOT_GRANT`, `LAST_OWNER`, `ROLE_IN_USE`, `SYSTEM_ROLE` |
| Subscription (`saas.ts`)       | `PLAN_LIMIT_REACHED`, `FEATURE_NOT_IN_PLAN`, `SUBSCRIPTION_INACTIVE` (HTTP 402), `PLATFORM_ADMIN_REQUIRED`, `INVALID_STATE`                                                                                                                                                              |
| Catalogue (`catalog.ts`)       | `IN_USE`, `IMPORT_INVALID`                                                                                                                                                                                                                                                               |
| Pricing (`pricing.ts`)         | `NO_RATE`                                                                                                                                                                                                                                                                                |
| Bookings (`bookings.ts`)       | `NOT_AVAILABLE`, `INVALID_STATUS`, `RULES_BROKEN`                                                                                                                                                                                                                                        |
| Rentals (`rentals.ts`)         | `NOT_READY`, `INVALID_STATUS`, `STORAGE_UNAVAILABLE`, `UPLOAD_INCOMPLETE`                                                                                                                                                                                                                |
| Payments (`payments.ts`)       | `IDEMPOTENCY_KEY_REQUIRED`, `IDEMPOTENCY_KEY_REUSED`, `INVALID_PAYMENT_STATUS`, `PROVIDER_UNAVAILABLE`, `INVALID_SIGNATURE`                                                                                                                                                              |
| Public site (`storefront.ts`)  | `STORE_NOT_FOUND`, `ONLINE_BOOKING_OFF`, `CUSTOMER_PROFILE_REQUIRED`, `EMAIL_NOT_VERIFIED`, `CUSTOMER_BLOCKED`, `DOMAIN_TAKEN`, `DOMAIN_NOT_VERIFIED`, `TOO_MANY_PENDING`                                                                                                                |
| Maintenance (`maintenance.ts`) | `MAINTENANCE_UNIT_BOOKED`, `MAINTENANCE_UNIT_BUSY`, `MAINTENANCE_WRONG_STATUS`, `MAINTENANCE_UPLOAD_INCOMPLETE`                                                                                                                                                                          |
| Assistant (`ai.ts`)            | `AI_DISABLED`                                                                                                                                                                                                                                                                            |

Only the general codes have a fixed status in the filter; the status of a domain code is set where it is thrown. A booking or allocation that loses a race answers `409 NOT_AVAILABLE`.

### Validation

Bodies, queries and path parameters are parsed with `ZodValidationPipe` against the shared schemas. A failure answers `422 VALIDATION_FAILED` with field-level `details`. Unknown keys are dropped, not rejected. JSON bodies are limited to 100 kB, except `POST /products/import` and `POST /assets/import`, which accept 1 MB (`app.setup.ts`); their schemas cap the CSV text at 900,000 characters.

### Pagination, sorting, search and filters

List endpoints extend `paginationQuerySchema` (`packages/validation/src/pagination.ts`):

| Parameter  | Rule                                                                                                                                   |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `page`     | Integer from 1; default 1                                                                                                              |
| `pageSize` | Integer 1 to 100; default 20                                                                                                           |
| `sort`     | Comma-separated field names, `-` prefix for descending (`-createdAt,name`). Fields an endpoint does not allow are ignored, not refused |
| `q`        | Free-text search, up to 200 characters, where the endpoint supports it                                                                 |

Other filters (status, branch, dates, product and so on) are specific to each endpoint and defined by its query schema in `packages/validation`. Some lists are not paged because they are small by nature (categories, branches, roles, rates).

### Authentication, permissions and plan features

The global `AuthGuard` (`apps/api/src/common/security/auth.guard.ts`) protects every route not marked `@Public()`. The Access column reads as follows:

| Access                          | Meaning                                                                                                                                                                                                                                                                        |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Public                          | No session needed. The guard does nothing; rate limits and the Origin check still apply                                                                                                                                                                                        |
| Session                         | Any signed-in user. Used for a person's own account and for the customer portal, where the service then requires the caller's own customer record at the business in the path                                                                                                  |
| Session; decided in the service | `@RequirePermissions()` with an empty list: any signed-in member of a business passes the permission check, the guard still applies the business, subscription and plan checks, and the service checks the permission that fits the kind of file. See the note under Documents |
| One or more permission keys     | The caller must hold every listed permission in the business of their session (`403 PERMISSION_DENIED`; `403 NO_TENANT_CONTEXT` without a business). Some services apply branch restrictions on top                                                                            |
| Platform admin                  | `@PlatformAdminOnly()`: the user's `is_platform_admin` flag (`403 PLATFORM_ADMIN_REQUIRED`). Tenant permissions do not apply                                                                                                                                                   |

On routes that require a permission the guard also refuses state-changing requests when the business's subscription is not `TRIALING`, `ACTIVE` or `PAST_DUE` (`402 SUBSCRIPTION_INACTIVE`), unless the route is marked as allowed, and refuses a route whose Plan feature the business's plan lacks (`403 FEATURE_NOT_IN_PLAN`). Numeric plan limits (users, branches, bookings per month, storage) are enforced inside services and answer `409 PLAN_LIMIT_REACHED`.

### CSRF and Origin

Every non-`GET`/`HEAD`/`OPTIONS` request on a non-public route must carry `X-CSRF-Token`, the value returned as `csrfToken` by the session endpoints (`403 CSRF_FAILED`). Separately, any state-changing request that carries an `Origin` header not listed in `CORS_ORIGINS` is refused before routing (`403 ORIGIN_NOT_ALLOWED`); this is what protects the public `POST` routes. Requests with no `Origin` header (non-browser clients) pass that check.

### Rate limits

Limits are fixed windows in Redis declared per route with `@RateLimit` (`apps/api/src/common/security/rate-limit.guard.ts`), counted per client IP, per IP and email, or per signed-in user. Over the limit: `429 RATE_LIMITED` with `Retry-After`. If Redis cannot be reached a limited route answers `503`. Separately, any route answers `503 SERVICE_UNAVAILABLE` when the database is too busy to start its transaction: a request waits up to 10 seconds for a connection (`apps/api/src/common/database/tenant-db.service.ts`, `apps/api/src/common/http/all-exceptions.filter.ts`). A client may retry it. Routes with “—” in the Rate limit column have no limit; there is no global default.

### Idempotency keys

Requests that move money take an `Idempotency-Key` header (`apps/api/src/modules/payments/http/idempotency-key.decorator.ts`): recording a payment, creating a refund, deducting a deposit, and a customer starting an online payment. Without the header: `400 IDEMPOTENCY_KEY_REQUIRED`. The key is claimed in the same database transaction as the work and kept for 7 days (`idempotency.service.ts`); the same key with the same request returns the first answer, and the same key with a different request or route answers `422 IDEMPOTENCY_KEY_REUSED`. Keys are scoped to the business. Recording a subscription payment as a platform administrator carries its key in the body (`idempotencyKey`) instead.

### Gateway notifications

`POST /webhooks/payments/:provider` is public and is authenticated by the provider's signature over the raw request body, not by a session. An invalid signature answers `401 INVALID_SIGNATURE`. Only the `sandbox` stand-in provider exists.

## Routes

### Health

Unversioned and outside `/api/v1`.

| Method | Path            | Access | Plan feature | Rate limit | Purpose                                                |
| ------ | --------------- | ------ | ------------ | ---------- | ------------------------------------------------------ |
| `GET`  | `/health/live`  | Public | —            | —          | Liveness probe: the process is running.                |
| `GET`  | `/health/ready` | Public | —            | —          | Readiness probe: the database and Redis are reachable. |

### Authentication and own account

Details in [authentication](authentication.md). Customers of a business sign in with the same `/auth/login`.

| Method   | Path                        | Access  | Plan feature | Rate limit                              | Purpose                                                                                                                                           |
| -------- | --------------------------- | ------- | ------------ | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST`   | `/auth/register`            | Public  | —            | 10/hour per IP                          | Create a business and its owner account, and sign in. Optional `businessTypes` (keys from `GET /public/business-types`) sets up those categories. |
| `POST`   | `/auth/login`               | Public  | —            | 30/5 min per IP; 10/15 min per IP+email | Sign in with email and password.                                                                                                                  |
| `POST`   | `/auth/refresh`             | Public  | —            | 120/min per IP                          | Exchange the refresh cookie for a new access token (rotation).                                                                                    |
| `POST`   | `/auth/logout`              | Public  | —            | —                                       | End the current session. Works even after the access token expired.                                                                               |
| `GET`    | `/auth/me`                  | Session | —            | —                                       | The signed-in user, current business, roles, and permissions.                                                                                     |
| `PATCH`  | `/auth/me`                  | Session | —            | 20/15 min per user                      | Change the name on your own account. Returns the updated session.                                                                                 |
| `POST`   | `/auth/switch-tenant`       | Session | —            | —                                       | Act in another business the user belongs to.                                                                                                      |
| `POST`   | `/auth/verify-email`        | Public  | —            | 30/15 min per IP                        | Confirm an email address with the emailed token.                                                                                                  |
| `POST`   | `/auth/resend-verification` | Session | —            | 3/15 min per user                       | Send the email-verification message again.                                                                                                        |
| `POST`   | `/auth/forgot-password`     | Public  | —            | 10/15 min per IP; 3/hour per IP+email   | Request a password-reset email. Always answers 204.                                                                                               |
| `POST`   | `/auth/reset-password`      | Public  | —            | 20/15 min per IP                        | Set a new password with the emailed token. Ends every session.                                                                                    |
| `POST`   | `/auth/change-password`     | Session | —            | 10/15 min per user                      | Change the password. Ends every other session.                                                                                                    |
| `GET`    | `/auth/sessions`            | Session | —            | —                                       | Devices where the user is signed in.                                                                                                              |
| `DELETE` | `/auth/sessions`            | Session | —            | —                                       | Sign out every other device.                                                                                                                      |
| `DELETE` | `/auth/sessions/:id`        | Session | —            | —                                       | Sign out one device.                                                                                                                              |
| `GET`    | `/auth/invitations/:token`  | Public  | —            | 30/15 min per IP                        | What an invitation offers, before accepting it.                                                                                                   |
| `POST`   | `/auth/invitations/accept`  | Public  | —            | 20/15 min per IP                        | Accept an invitation and sign in.                                                                                                                 |

### Team, roles and audit log

Module `access` and `audit`. A person can grant or act on only what they hold themselves (`403 CANNOT_GRANT`).

#### Members

| Method   | Path                    | Access           | Plan feature | Rate limit | Purpose                                                          |
| -------- | ----------------------- | ---------------- | ------------ | ---------- | ---------------------------------------------------------------- |
| `GET`    | `/members`              | `members.read`   | —            | —          | People who belong to the current business.                       |
| `PUT`    | `/members/:id/roles`    | `members.update` | —            | —          | Replace a member's roles.                                        |
| `PUT`    | `/members/:id/branches` | `members.update` | —            | —          | Restrict a member to branches. An empty list means every branch. |
| `PATCH`  | `/members/:id/status`   | `members.update` | —            | —          | Suspend or reactivate a member.                                  |
| `DELETE` | `/members/:id`          | `members.remove` | —            | —          | Remove a member from the business.                               |

#### Invitations

| Method   | Path               | Access           | Plan feature | Rate limit | Purpose                                       |
| -------- | ------------------ | ---------------- | ------------ | ---------- | --------------------------------------------- |
| `GET`    | `/invitations`     | `members.read`   | —            | —          | Invitations sent by the current business.     |
| `POST`   | `/invitations`     | `members.invite` | —            | —          | Invite a person by email to join with a role. |
| `DELETE` | `/invitations/:id` | `members.invite` | —            | —          | Revoke a pending invitation.                  |

#### Roles and permissions

| Method   | Path           | Access         | Plan feature   | Rate limit | Purpose                                   |
| -------- | -------------- | -------------- | -------------- | ---------- | ----------------------------------------- |
| `GET`    | `/permissions` | `roles.read`   | —              | —          | Every permission that a role can contain. |
| `GET`    | `/roles`       | `roles.read`   | —              | —          | Roles of the current business.            |
| `POST`   | `/roles`       | `roles.manage` | `custom_roles` | —          | Create a custom role.                     |
| `PUT`    | `/roles/:id`   | `roles.manage` | `custom_roles` | —          | Change a custom role.                     |
| `DELETE` | `/roles/:id`   | `roles.manage` | —              | —          | Delete a custom role that is not in use.  |

#### Audit log

| Method | Path          | Access       | Plan feature | Rate limit | Purpose                                          |
| ------ | ------------- | ------------ | ------------ | ---------- | ------------------------------------------------ |
| `GET`  | `/audit-logs` | `audit.read` | `audit_log`  | —          | Audit log of the current business, newest first. |

### Business, branches and subscription

Modules `organization` and `billing`. See [SaaS](../modules/saas.md).

#### Business profile and holidays

| Method   | Path                     | Access            | Plan feature | Rate limit | Purpose                                                  |
| -------- | ------------------------ | ----------------- | ------------ | ---------- | -------------------------------------------------------- |
| `GET`    | `/business`              | `settings.read`   | —            | —          | Profile, regional and tax settings, hours, and policies. |
| `PUT`    | `/business`              | `settings.manage` | —            | —          | Replace the business profile and settings.               |
| `GET`    | `/business/holidays`     | `settings.read`   | —            | —          | Days the business is closed.                             |
| `POST`   | `/business/holidays`     | `settings.manage` | —            | —          | Add a holiday for every branch or for one.               |
| `DELETE` | `/business/holidays/:id` | `settings.manage` | —            | —          | Remove a holiday.                                        |

#### Branches

| Method  | Path                    | Access            | Plan feature | Rate limit | Purpose                                      |
| ------- | ----------------------- | ----------------- | ------------ | ---------- | -------------------------------------------- |
| `GET`   | `/branches`             | `branches.read`   | —            | —          | Branches the caller can see.                 |
| `POST`  | `/branches`             | `branches.manage` | —            | —          | Create a branch, if the plan allows another. |
| `PUT`   | `/branches/:id`         | `branches.manage` | —            | —          | Change a branch.                             |
| `PATCH` | `/branches/:id/status`  | `branches.manage` | —            | —          | Activate or deactivate a branch.             |
| `POST`  | `/branches/:id/default` | `branches.manage` | —            | —          | Make this the default branch.                |

#### Subscription of the business

| Method | Path                             | Access           | Plan feature | Rate limit       | Purpose                                                                                                                                        |
| ------ | -------------------------------- | ---------------- | ------------ | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/billing`                       | `billing.read`   | —            | —                | Subscription, limits, usage, and outstanding balance.                                                                                          |
| `GET`  | `/billing/plans`                 | `billing.read`   | —            | —                | Plans the business can choose.                                                                                                                 |
| `GET`  | `/billing/invoices`              | `billing.read`   | —            | —                | Subscription invoices of the business, newest first.                                                                                           |
| `POST` | `/billing/change-plan`           | `billing.manage` | —            | 20/hour per user | Change plan. An upgrade applies now and issues an invoice; a downgrade waits for the period end. (allowed with an ended subscription)          |
| `POST` | `/billing/extra-categories`      | `billing.manage` | —            | 20/hour per user | Set how many extra main categories are paid for. Adding applies now and, on a paid subscription, issues an invoice for the rest of the period. |
| `POST` | `/billing/cancel-pending-change` | `billing.manage` | —            | —                | Drop a downgrade that has not taken effect yet.                                                                                                |
| `POST` | `/billing/cancel`                | `billing.manage` | —            | 20/hour per user | Stop renewal at the end of the current period.                                                                                                 |
| `POST` | `/billing/resume`                | `billing.manage` | —            | —                | Undo a cancellation that has not taken effect yet.                                                                                             |

### Catalogue

Module `catalog`. See [inventory](../modules/inventory.md). Import and export carry CSV as text inside JSON.

#### Categories and attributes

| Method   | Path                                      | Access           | Plan feature | Rate limit | Purpose                                                  |
| -------- | ----------------------------------------- | ---------------- | ------------ | ---------- | -------------------------------------------------------- |
| `GET`    | `/categories`                             | `catalog.read`   | —            | —          | Every category and subcategory.                          |
| `GET`    | `/categories/templates`                   | `catalog.read`   | —            | —          | Ready-made categories that can be added in one step.     |
| `POST`   | `/categories`                             | `catalog.manage` | —            | —          | Create a category.                                       |
| `POST`   | `/categories/from-template`               | `catalog.manage` | —            | —          | Create a category and its attributes from a template.    |
| `GET`    | `/categories/:id`                         | `catalog.read`   | —            | —          | A category with its own and inherited attributes.        |
| `PUT`    | `/categories/:id`                         | `catalog.manage` | —            | —          | Change a category.                                       |
| `PATCH`  | `/categories/:id/status`                  | `catalog.manage` | —            | —          | Archive or restore a category.                           |
| `DELETE` | `/categories/:id`                         | `catalog.manage` | —            | —          | Delete a category that has no products or subcategories. |
| `POST`   | `/categories/:id/attributes`              | `catalog.manage` | —            | —          | Add an attribute to a category.                          |
| `PUT`    | `/categories/:id/attributes/:attributeId` | `catalog.manage` | —            | —          | Change an attribute. Its key, type, and scope are fixed. |
| `DELETE` | `/categories/:id/attributes/:attributeId` | `catalog.manage` | —            | —          | Delete an attribute and the values stored for it.        |

#### Products

| Method   | Path                                | Access           | Plan feature | Rate limit      | Purpose                                                    |
| -------- | ----------------------------------- | ---------------- | ------------ | --------------- | ---------------------------------------------------------- |
| `GET`    | `/products`                         | `catalog.read`   | —            | —               | Products, with search, filters, sorting, and stock totals. |
| `GET`    | `/products/export`                  | `catalog.read`   | —            | —               | Every product as CSV text.                                 |
| `POST`   | `/products/import`                  | `catalog.manage` | —            | 10/min per user | Create products from CSV text. All rows or none.           |
| `POST`   | `/products`                         | `catalog.manage` | —            | —               | Create a product.                                          |
| `GET`    | `/products/:id`                     | `catalog.read`   | —            | —               | A product with its attributes, variants, and links.        |
| `PUT`    | `/products/:id`                     | `catalog.manage` | —            | —               | Change a product.                                          |
| `PATCH`  | `/products/:id/status`              | `catalog.manage` | —            | —               | Publish, unpublish, or archive a product.                  |
| `DELETE` | `/products/:id`                     | `catalog.manage` | —            | —               | Delete a product that has no inventory history.            |
| `POST`   | `/products/:id/variants`            | `catalog.manage` | —            | —               | Add a variant.                                             |
| `PUT`    | `/products/:id/variants/:variantId` | `catalog.manage` | —            | —               | Change a variant.                                          |
| `DELETE` | `/products/:id/variants/:variantId` | `catalog.manage` | —            | —               | Delete a variant that has no inventory history.            |
| `PUT`    | `/products/:id/links`               | `catalog.manage` | —            | —               | Replace bundle components, accessories, and add-ons.       |

### Inventory

Module `inventory`. Records in a branch the caller is not allowed in answer `404`.

#### Assets

| Method | Path                    | Access             | Plan feature | Rate limit      | Purpose                                                         |
| ------ | ----------------------- | ------------------ | ------------ | --------------- | --------------------------------------------------------------- |
| `GET`  | `/assets`               | `inventory.read`   | —            | —               | Individually tracked items, with search and filters.            |
| `GET`  | `/assets/export`        | `inventory.read`   | —            | —               | Every asset the caller can see, as CSV text.                    |
| `POST` | `/assets/import`        | `inventory.manage` | —            | 10/min per user | Register assets from CSV text. All rows or none.                |
| `POST` | `/assets`               | `inventory.manage` | —            | —               | Register an asset.                                              |
| `GET`  | `/assets/:id`           | `inventory.read`   | —            | —               | An asset with its attributes, condition history, and movements. |
| `PUT`  | `/assets/:id`           | `inventory.manage` | —            | —               | Change an asset’s details.                                      |
| `POST` | `/assets/:id/status`    | `inventory.manage` | —            | —               | Set whether the asset can be put to work.                       |
| `POST` | `/assets/:id/condition` | `inventory.manage` | —            | —               | Record the asset’s physical condition.                          |
| `POST` | `/assets/:id/transfer`  | `inventory.manage` | —            | —               | Move the asset to another branch.                               |
| `POST` | `/assets/:id/retire`    | `inventory.manage` | —            | —               | Retire the asset for good.                                      |

#### Counted stock

| Method | Path                      | Access             | Plan feature | Rate limit | Purpose                                                                      |
| ------ | ------------------------- | ------------------ | ------------ | ---------- | ---------------------------------------------------------------------------- |
| `GET`  | `/inventory/dashboard`    | `inventory.read`   | —            | —          | Every figure on the inventory dashboard; `months` = 3, 6 or 12 (default 12). |
| `GET`  | `/inventory/balances`     | `inventory.read`   | —            | —          | Counted stock per product, variant, and branch.                              |
| `GET`  | `/inventory/movements`    | `inventory.read`   | —            | —          | History of every change to stock and assets.                                 |
| `POST` | `/inventory/receive`      | `inventory.manage` | —            | —          | Add units to a branch.                                                       |
| `POST` | `/inventory/adjust`       | `inventory.manage` | —            | —          | Set the total to a counted figure.                                           |
| `POST` | `/inventory/write-off`    | `inventory.manage` | —            | —          | Remove units for good.                                                       |
| `POST` | `/inventory/transfer`     | `inventory.manage` | —            | —          | Move units between branches.                                                 |
| `POST` | `/inventory/availability` | `inventory.manage` | —            | —          | Hold units back from renting, or return them.                                |

#### Bookable resources

| Method   | Path                      | Access             | Plan feature | Rate limit | Purpose                                                    |
| -------- | ------------------------- | ------------------ | ------------ | ---------- | ---------------------------------------------------------- |
| `GET`    | `/resources`              | `inventory.read`   | —            | —          | Bookable resources such as courts and halls.               |
| `POST`   | `/resources`              | `inventory.manage` | —            | —          | Add a resource.                                            |
| `GET`    | `/resources/:id`          | `inventory.read`   | —            | —          | A resource with its attributes and weekly schedule.        |
| `PUT`    | `/resources/:id`          | `inventory.manage` | —            | —          | Change a resource.                                         |
| `PATCH`  | `/resources/:id/status`   | `inventory.manage` | —            | —          | Activate, deactivate, or put a resource under maintenance. |
| `PUT`    | `/resources/:id/schedule` | `inventory.manage` | —            | —          | Replace the weekly schedule.                               |
| `DELETE` | `/resources/:id`          | `inventory.manage` | —            | —          | Delete a resource.                                         |

### Pricing and rental rules

Module `pricing`. See [pricing](../modules/pricing.md).

#### Rates

| Method | Path                  | Access           | Plan feature | Rate limit | Purpose                          |
| ------ | --------------------- | ---------------- | ------------ | ---------- | -------------------------------- |
| `GET`  | `/products/:id/rates` | `pricing.read`   | —            | —          | The rates of a product.          |
| `PUT`  | `/products/:id/rates` | `pricing.manage` | —            | —          | Replace every rate of a product. |

#### Pricing rules

| Method   | Path                 | Access           | Plan feature | Rate limit | Purpose                                                       |
| -------- | -------------------- | ---------------- | ------------ | ---------- | ------------------------------------------------------------- |
| `GET`    | `/pricing-rules`     | `pricing.read`   | —            | —          | Pricing rules, optionally only those that apply to a product. |
| `POST`   | `/pricing-rules`     | `pricing.manage` | —            | —          | Add a pricing rule.                                           |
| `PUT`    | `/pricing-rules/:id` | `pricing.manage` | —            | —          | Change a pricing rule.                                        |
| `DELETE` | `/pricing-rules/:id` | `pricing.manage` | —            | —          | Delete a pricing rule.                                        |

#### Add-ons and fees

| Method   | Path           | Access           | Plan feature | Rate limit | Purpose                                                         |
| -------- | -------------- | ---------------- | ------------ | ---------- | --------------------------------------------------------------- |
| `GET`    | `/add-ons`     | `pricing.read`   | —            | —          | Add-ons and fees, optionally only those offered with a product. |
| `POST`   | `/add-ons`     | `pricing.manage` | —            | —          | Add an add-on or fee.                                           |
| `PUT`    | `/add-ons/:id` | `pricing.manage` | —            | —          | Change an add-on or fee.                                        |
| `DELETE` | `/add-ons/:id` | `pricing.manage` | —            | —          | Delete an add-on or fee.                                        |

#### Discount codes

| Method   | Path                  | Access           | Plan feature | Rate limit | Purpose                                                             |
| -------- | --------------------- | ---------------- | ------------ | ---------- | ------------------------------------------------------------------- |
| `GET`    | `/discount-codes`     | `pricing.manage` | —            | —          | Discount codes. Codes are secrets, so listing needs pricing.manage. |
| `POST`   | `/discount-codes`     | `pricing.manage` | —            | —          | Add a discount code.                                                |
| `PUT`    | `/discount-codes/:id` | `pricing.manage` | —            | —          | Change a discount code.                                             |
| `DELETE` | `/discount-codes/:id` | `pricing.manage` | —            | —          | Delete a discount code that was never used.                         |

#### Rental rules

| Method   | Path                      | Access           | Plan feature | Rate limit | Purpose                                                                   |
| -------- | ------------------------- | ---------------- | ------------ | ---------- | ------------------------------------------------------------------------- |
| `GET`    | `/rental-rules`           | `pricing.read`   | —            | —          | Every rule set: the business default, per category, per product.          |
| `GET`    | `/rental-rules/effective` | `pricing.read`   | —            | —          | The rules that apply to a product after inheritance.                      |
| `PUT`    | `/rental-rules`           | `pricing.manage` | —            | —          | Create or replace the rule set of the business, a category, or a product. |
| `DELETE` | `/rental-rules/:id`       | `pricing.manage` | —            | —          | Remove a rule set so its scope inherits again.                            |

#### Blackout dates

| Method   | Path                  | Access           | Plan feature | Rate limit | Purpose                                  |
| -------- | --------------------- | ---------------- | ------------ | ---------- | ---------------------------------------- |
| `GET`    | `/blackout-dates`     | `pricing.read`   | —            | —          | Dates on which rentals are not possible. |
| `POST`   | `/blackout-dates`     | `pricing.manage` | —            | —          | Block a range of dates.                  |
| `DELETE` | `/blackout-dates/:id` | `pricing.manage` | —            | —          | Remove a blackout.                       |

#### Quotes

| Method | Path      | Access         | Plan feature | Rate limit       | Purpose                                                                |
| ------ | --------- | -------------- | ------------ | ---------------- | ---------------------------------------------------------------------- |
| `POST` | `/quotes` | `pricing.read` | —            | 120/min per user | Price a rental and check it against the rental rules. Changes nothing. |

### Customers

Modules `customers` and `documents`.

#### Customers

| Method   | Path             | Access             | Plan feature | Rate limit | Purpose                                                  |
| -------- | ---------------- | ------------------ | ------------ | ---------- | -------------------------------------------------------- |
| `GET`    | `/customers`     | `customers.read`   | —            | —          | Customers, with search by name, email, or phone.         |
| `GET`    | `/customers/:id` | `customers.read`   | —            | —          | One customer.                                            |
| `POST`   | `/customers`     | `customers.manage` | —            | —          | Add a customer.                                          |
| `PUT`    | `/customers/:id` | `customers.manage` | —            | —          | Change a customer, including blocking or archiving them. |
| `DELETE` | `/customers/:id` | `customers.manage` | —            | —          | Delete a customer who has no bookings.                   |

#### Customer documents

| Method   | Path                                          | Access             | Plan feature | Rate limit | Purpose                                              |
| -------- | --------------------------------------------- | ------------------ | ------------ | ---------- | ---------------------------------------------------- |
| `GET`    | `/customers/:customerId/documents`            | `customers.read`   | —            | —          | Identity and other documents on file for a customer. |
| `POST`   | `/customers/:customerId/documents`            | `customers.manage` | —            | —          | File an uploaded document under a customer.          |
| `POST`   | `/customers/:customerId/documents/:id/verify` | `customers.manage` | —            | —          | Mark a document as checked against the original.     |
| `DELETE` | `/customers/:customerId/documents/:id/verify` | `customers.manage` | —            | —          | Undo the verification of a document.                 |
| `DELETE` | `/customers/:customerId/documents/:id`        | `customers.manage` | —            | —          | Remove a customer document and its file.             |

### Bookings and availability

Module `bookings`; the request inbox is in module `storefront`. See [booking](../modules/booking.md).

#### Bookings

| Method | Path                       | Access            | Plan feature | Rate limit      | Purpose                                                                                                           |
| ------ | -------------------------- | ----------------- | ------------ | --------------- | ----------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/bookings`                | `bookings.read`   | —            | —               | Bookings, with search and filters. Give `from` and `to` for a calendar window.                                    |
| `POST` | `/bookings`                | `bookings.create` | —            | 60/min per user | Create a booking, or a repeating series. Units are set aside in the same transaction; 409 when they are not free. |
| `GET`  | `/bookings/:id`            | `bookings.read`   | —            | —               | One booking with its items, stored prices, units, history, and notes.                                             |
| `POST` | `/bookings/:id/confirm`    | `bookings.manage` | —            | —               | Confirm or approve a pending booking.                                                                             |
| `POST` | `/bookings/:id/reject`     | `bookings.manage` | —            | —               | Reject a pending booking and release its units.                                                                   |
| `POST` | `/bookings/:id/cancel`     | `bookings.manage` | —            | —               | Cancel a pending or confirmed booking and release its units.                                                      |
| `POST` | `/bookings/:id/no-show`    | `bookings.manage` | —            | —               | Mark a confirmed booking whose customer did not come.                                                             |
| `POST` | `/bookings/:id/reschedule` | `bookings.manage` | —            | —               | Move a booking to another period. It is priced and allocated again; 409 if not free.                              |
| `POST` | `/bookings/:id/notes`      | `bookings.create` | —            | —               | Add an internal note to a booking.                                                                                |

#### Availability and blocked time

| Method   | Path                       | Access            | Plan feature | Rate limit       | Purpose                                                                |
| -------- | -------------------------- | ----------------- | ------------ | ---------------- | ---------------------------------------------------------------------- |
| `GET`    | `/availability`            | `bookings.read`   | —            | 240/min per user | How many units of a product are free at a branch for a period.         |
| `GET`    | `/availability/slots`      | `bookings.read`   | —            | —                | The bookable slots of one day for each resource of a product.          |
| `GET`    | `/availability/timeline`   | `bookings.read`   | —            | —                | Each asset, resource, and stock row of a branch with what occupies it. |
| `GET`    | `/availability/blocks`     | `bookings.read`   | —            | —                | Blocked time that has not ended yet.                                   |
| `POST`   | `/availability/blocks`     | `bookings.manage` | —            | —                | Take an asset or resource out of booking for a time.                   |
| `DELETE` | `/availability/blocks/:id` | `bookings.manage` | —            | —                | Remove blocked time.                                                   |

#### Customer requests (staff inbox)

| Method | Path                            | Access            | Plan feature | Rate limit | Purpose                                                                                        |
| ------ | ------------------------------- | ----------------- | ------------ | ---------- | ---------------------------------------------------------------------------------------------- |
| `GET`  | `/customer-requests`            | `bookings.read`   | —            | —          | What customers have asked for through the portal.                                              |
| `GET`  | `/customer-requests/open-count` | `bookings.read`   | —            | —          | How many requests are waiting for an answer.                                                   |
| `POST` | `/customer-requests/:id/answer` | `bookings.manage` | —            | —          | Answer a request. This records the answer only: change the booking with the usual tools first. |

### Rentals and agreements

Module `rentals`. See [rentals](../modules/rentals.md). There are no separate contract or inspection modules: both are part of this one.

#### Rentals

| Method | Path                                   | Access            | Plan feature | Rate limit | Purpose                                                   |
| ------ | -------------------------------------- | ----------------- | ------------ | ---------- | --------------------------------------------------------- |
| `GET`  | `/rentals`                             | `rentals.read`    | —            | —          | Rentals: out, overdue, or returned.                       |
| `POST` | `/rentals`                             | `rentals.process` | —            | —          | Hand a confirmed booking over to the customer.            |
| `GET`  | `/rentals/:id`                         | `rentals.read`    | —            | —          | One rental with its inspections, charges, and extensions. |
| `POST` | `/rentals/:id/extend`                  | `rentals.manage`  | —            | —          | Move the return time later, if the units are free.        |
| `GET`  | `/rentals/:id/return-preview`          | `rentals.read`    | —            | —          | The late fee a return would bring.                        |
| `POST` | `/rentals/:id/check-in`                | `rentals.process` | —            | —          | Take the rental back, with inspections and charges.       |
| `POST` | `/rentals/:id/charges`                 | `rentals.manage`  | —            | —          | Add a charge to a rental.                                 |
| `POST` | `/rentals/:id/charges/:chargeId/waive` | `rentals.manage`  | —            | —          | Waive a charge, with a reason.                            |

#### Hand-over readiness and agreements of a booking

| Method | Path                      | Access            | Plan feature | Rate limit | Purpose                                                          |
| ------ | ------------------------- | ----------------- | ------------ | ---------- | ---------------------------------------------------------------- |
| `GET`  | `/bookings/:id/check-out` | `rentals.read`    | —            | —          | Whether a booking is ready to hand over, and what is in the way. |
| `GET`  | `/bookings/:id/contracts` | `rentals.read`    | —            | —          | Agreements issued for a booking.                                 |
| `POST` | `/bookings/:id/contracts` | `rentals.process` | —            | —          | Generate the rental agreement for a booking as a PDF.            |

#### Agreements and wording

| Method | Path                         | Access             | Plan feature | Rate limit | Purpose                                                                       |
| ------ | ---------------------------- | ------------------ | ------------ | ---------- | ----------------------------------------------------------------------------- |
| `POST` | `/contracts/:id/acknowledge` | `rentals.process`  | —            | —          | Record that the customer accepted the agreement. Not an electronic signature. |
| `GET`  | `/contract-templates`        | `rentals.read`     | —            | —          | Agreement wording, every version, newest first.                               |
| `GET`  | `/contract-templates/fields` | `rentals.read`     | —            | —          | The placeholders the agreement wording may use.                               |
| `PUT`  | `/contract-templates`        | `contracts.manage` | —            | —          | Save new agreement wording as the next version.                               |

### Documents

Module `documents`. These routes are declared with an empty permission list. The service decides by the kind of file: uploading needs the permission that fits the kind, and reading follows the booking or customer the file belongs to and the caller's branches. An empty list still counts as declaring permissions: the guard requires a selected business (`403 NO_TENANT_CONTEXT`) and refuses a write when the subscription has ended (`402 SUBSCRIPTION_INACTIVE`), as for any other staff route (`apps/api/src/common/security/auth.guard.ts`).

| Method   | Path                       | Access                          | Plan feature | Rate limit       | Purpose                                                    |
| -------- | -------------------------- | ------------------------------- | ------------ | ---------------- | ---------------------------------------------------------- |
| `GET`    | `/documents`               | Session; decided in the service | —            | —                | Files of one booking.                                      |
| `POST`   | `/documents/uploads`       | Session; decided in the service | —            | 120/min per user | Reserve a file and get a short-lived link to upload it to. |
| `POST`   | `/documents/:id/complete`  | Session; decided in the service | —            | —                | Confirm that the upload arrived.                           |
| `GET`    | `/documents/:id/download`  | Session; decided in the service | —            | 120/min per user | A short-lived link to the file. Each request is recorded.  |
| `GET`    | `/documents/:id/downloads` | Session; decided in the service | —            | —                | Who has been given a link to the file.                     |
| `DELETE` | `/documents/:id`           | Session; decided in the service | —            | —                | Remove an attachment or an unused photograph.              |

### Payments and finance

Module `payments`, which also holds deposits, refunds, the ledger and receipts. See [payments](../modules/payments.md).

#### Payments

| Method | Path                    | Access            | Plan feature | Rate limit      | Purpose                                                                              |
| ------ | ----------------------- | ----------------- | ------------ | --------------- | ------------------------------------------------------------------------------------ |
| `GET`  | `/payments`             | `payments.read`   | —            | —               | Payments, newest first.                                                              |
| `GET`  | `/payments/config`      | `payments.read`   | —            | —               | Which ways of paying this deployment offers.                                         |
| `GET`  | `/payments/:id`         | `payments.read`   | —            | —               | One payment, with what it paid for.                                                  |
| `POST` | `/payments`             | `payments.record` | —            | 60/min per user | Record a payment for a booking, or start an online one. (`Idempotency-Key` required) |
| `POST` | `/payments/:id/verify`  | `payments.verify` | —            | —               | Confirm a bank transfer or e-wallet payment.                                         |
| `POST` | `/payments/:id/reject`  | `payments.verify` | —            | —               | Mark a payment that never arrived.                                                   |
| `POST` | `/payments/:id/receipt` | `payments.read`   | —            | —               | The numbered acknowledgment of a payment. Issued once; asking again returns it.      |

#### Refunds

| Method | Path       | Access            | Plan feature | Rate limit      | Purpose                                                                                 |
| ------ | ---------- | ----------------- | ------------ | --------------- | --------------------------------------------------------------------------------------- |
| `GET`  | `/refunds` | `payments.read`   | —            | —               | Refunds, newest first.                                                                  |
| `POST` | `/refunds` | `payments.refund` | —            | 60/min per user | Pay back part of a payment, or deposit that is still held. (`Idempotency-Key` required) |

#### Money of one booking

| Method | Path                           | Access            | Plan feature | Rate limit      | Purpose                                                                                     |
| ------ | ------------------------------ | ----------------- | ------------ | --------------- | ------------------------------------------------------------------------------------------- |
| `GET`  | `/bookings/:id/finance`        | `payments.read`   | —            | —               | What a booking owes, what has been paid, and its deposit.                                   |
| `POST` | `/bookings/:id/deposit/deduct` | `payments.refund` | —            | 60/min per user | Apply part of the deposit held to something the customer owes. (`Idempotency-Key` required) |

#### Finance

| Method | Path                     | Access         | Plan feature | Rate limit | Purpose                                                                |
| ------ | ------------------------ | -------------- | ------------ | ---------- | ---------------------------------------------------------------------- |
| `GET`  | `/finance/summary`       | `finance.read` | —            | —          | Collections, income, deposits, refunds and what is owed, for a period. |
| `GET`  | `/finance/outstanding`   | `finance.read` | —            | —          | Bookings that still owe something.                                     |
| `GET`  | `/finance/ledger`        | `finance.read` | —            | —          | Ledger entries, newest first.                                          |
| `GET`  | `/finance/trial-balance` | `finance.read` | —            | —          | Total debits and credits per account.                                  |

#### Gateway notifications

| Method | Path                           | Access | Plan feature | Rate limit     | Purpose                                                                       |
| ------ | ------------------------------ | ------ | ------------ | -------------- | ----------------------------------------------------------------------------- |
| `POST` | `/webhooks/payments/:provider` | Public | —            | 600/min per IP | Notifications from the payment gateway. Accepted only with a valid signature. |

### Maintenance

See [maintenance](../modules/maintenance.md).

| Method   | Path                                                    | Access               | Plan feature | Rate limit        | Purpose                                                                                                  |
| -------- | ------------------------------------------------------- | -------------------- | ------------ | ----------------- | -------------------------------------------------------------------------------------------------------- |
| `GET`    | `/maintenance/overview`                                 | `maintenance.read`   | —            | —                 | Counts of open maintenance, units out of service, and this month’s cost.                                 |
| `GET`    | `/maintenance/history`                                  | `maintenance.read`   | —            | —                 | Everything done to one asset or resource, with cost and downtime.                                        |
| `GET`    | `/maintenance/requests`                                 | `maintenance.read`   | —            | —                 | Maintenance requests, newest first.                                                                      |
| `POST`   | `/maintenance/requests`                                 | `maintenance.manage` | —            | —                 | Report a problem with an asset or resource, or raise one from a damage report.                           |
| `GET`    | `/maintenance/requests/:id`                             | `maintenance.read`   | —            | —                 | One maintenance request.                                                                                 |
| `POST`   | `/maintenance/requests/:id/close`                       | `maintenance.manage` | —            | —                 | Close a request as resolved or rejected.                                                                 |
| `GET`    | `/maintenance/work-orders`                              | `maintenance.read`   | —            | —                 | Work orders.                                                                                             |
| `POST`   | `/maintenance/work-orders`                              | `maintenance.manage` | —            | —                 | Plan work. Out-of-service work keeps its time out of booking, and is refused if the unit is booked then. |
| `GET`    | `/maintenance/work-orders/:id`                          | `maintenance.read`   | —            | —                 | One work order with costs, photographs, and upcoming bookings of the unit.                               |
| `PATCH`  | `/maintenance/work-orders/:id`                          | `maintenance.manage` | —            | —                 | Change a work order that has not started.                                                                |
| `POST`   | `/maintenance/work-orders/:id/start`                    | `maintenance.manage` | —            | —                 | Start the work. A unit taken out of service is marked so.                                                |
| `POST`   | `/maintenance/work-orders/:id/complete`                 | `maintenance.manage` | —            | —                 | Finish the work and say what becomes of the unit.                                                        |
| `POST`   | `/maintenance/work-orders/:id/cancel`                   | `maintenance.manage` | —            | —                 | Cancel a work order that is not finished.                                                                |
| `POST`   | `/maintenance/work-orders/:id/costs`                    | `maintenance.manage` | —            | —                 | Record an expense of the work.                                                                           |
| `DELETE` | `/maintenance/work-orders/:id/costs/:costId`            | `maintenance.manage` | —            | —                 | Remove an expense entered by mistake.                                                                    |
| `POST`   | `/maintenance/work-orders/:id/photos`                   | `maintenance.manage` | —            | 120/hour per user | Reserve a place for a before or after photograph; returns an upload link.                                |
| `POST`   | `/maintenance/work-orders/:id/photos/:photoId/complete` | `maintenance.manage` | —            | —                 | Confirm that the photograph arrived.                                                                     |
| `POST`   | `/maintenance/work-orders/:id/photos/:photoId/view`     | `maintenance.read`   | —            | —                 | A short-lived link that shows the photograph.                                                            |
| `DELETE` | `/maintenance/work-orders/:id/photos/:photoId`          | `maintenance.manage` | —            | —                 | Remove a photograph.                                                                                     |
| `GET`    | `/maintenance/schedules`                                | `maintenance.read`   | —            | —                 | Preventive maintenance schedules.                                                                        |
| `POST`   | `/maintenance/schedules`                                | `maintenance.manage` | —            | —                 | Set up maintenance that comes round every so many days.                                                  |
| `PATCH`  | `/maintenance/schedules/:id`                            | `maintenance.manage` | —            | —                 | Change a schedule, or switch it off.                                                                     |
| `DELETE` | `/maintenance/schedules/:id`                            | `maintenance.manage` | —            | —                 | Remove a schedule. Work orders it raised are kept.                                                       |
| `POST`   | `/maintenance/schedules/:id/raise`                      | `maintenance.manage` | —            | —                 | Raise the schedule’s next work order now.                                                                |

### Notifications

See [notifications](../modules/notifications.md). The inbox routes ask for `tenant.read`, which every built-in staff role holds.

#### Own inbox and preferences

| Method | Path                            | Access        | Plan feature | Rate limit | Purpose                                                            |
| ------ | ------------------------------- | ------------- | ------------ | ---------- | ------------------------------------------------------------------ |
| `GET`  | `/notifications/inbox`          | `tenant.read` | —            | —          | The signed-in person’s own in-app messages, newest first.          |
| `GET`  | `/notifications/inbox/summary`  | `tenant.read` | —            | —          | How many of them are unread.                                       |
| `POST` | `/notifications/inbox/read-all` | `tenant.read` | —            | —          | Mark every message as read.                                        |
| `POST` | `/notifications/inbox/:id/read` | `tenant.read` | —            | —          | Mark one message as read.                                          |
| `GET`  | `/notifications/my-preferences` | `tenant.read` | —            | —          | The notifications this person can receive, and their own switches. |
| `PUT`  | `/notifications/my-preferences` | `tenant.read` | —            | —          | Switch one’s own notifications on or off.                          |

#### Settings, wording and deliveries

| Method   | Path                                  | Access                 | Plan feature | Rate limit | Purpose                                                           |
| -------- | ------------------------------------- | ---------------------- | ------------ | ---------- | ----------------------------------------------------------------- |
| `GET`    | `/notifications/settings`             | `notifications.read`   | —            | —          | Every notification, its switches, and its wording.                |
| `PUT`    | `/notifications/settings/switches`    | `notifications.manage` | —            | —          | Switch notifications on or off for the business, per channel.     |
| `PUT`    | `/notifications/settings/reminder`    | `notifications.manage` | —            | —          | How long before a start or a due time customers are reminded.     |
| `PUT`    | `/notifications/templates`            | `notifications.manage` | —            | —          | Save the business’s own wording for one notification and channel. |
| `POST`   | `/notifications/templates/preview`    | `notifications.read`   | —            | —          | Show wording with example values. Nothing is saved or sent.       |
| `DELETE` | `/notifications/templates`            | `notifications.manage` | —            | —          | Go back to the built-in wording.                                  |
| `GET`    | `/notifications/deliveries`           | `notifications.read`   | —            | —          | Messages written for this business, newest first.                 |
| `GET`    | `/notifications/deliveries/:id`       | `notifications.read`   | —            | —          | One message, with every delivery attempt.                         |
| `POST`   | `/notifications/deliveries/:id/retry` | `notifications.manage` | —            | —          | Send a failed or skipped message again.                           |

### Reports

See [reports](../modules/reports.md). `GET /reports/export` needs `reports.read` at the guard and the permissions of the report being exported in the service.

| Method | Path                         | Access                                                                                                                        | Plan feature       | Rate limit         | Purpose                                                                                               |
| ------ | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------------ | ----------------------------------------------------------------------------------------------------- |
| `GET`  | `/reports/dashboard`         | Session; one of `bookings.read`, `rentals.read`, `inventory.read`, `maintenance.read`, `finance.read`, decided in the service | —                  | —                  | Every dashboard figure for a period and the one before. Sections the caller cannot read are left out. |
| `GET`  | `/reports/dashboard/metrics` | `tenant.read`                                                                                                                 | —                  | —                  | Today at a glance. Each block is null without access to its records.                                  |
| `GET`  | `/reports/bookings`          | `reports.read`, `bookings.read`                                                                                               | —                  | —                  | Bookings created in a period: status, channel, value, cancellations.                                  |
| `GET`  | `/reports/rentals`           | `reports.read`, `rentals.read`                                                                                                | —                  | —                  | Hand-overs, returns, late returns and what is overdue now.                                            |
| `GET`  | `/reports/inventory`         | `reports.read`, `inventory.read`                                                                                              | —                  | —                  | Units by status and how much each product was used.                                                   |
| `GET`  | `/reports/maintenance`       | `reports.read`, `maintenance.read`                                                                                            | —                  | —                  | Maintenance work, cost and downtime.                                                                  |
| `GET`  | `/reports/customers`         | `reports.read`, `customers.read`, `bookings.read`                                                                             | —                  | —                  | New, active and returning customers, and who booked most.                                             |
| `GET`  | `/reports/financial`         | `reports.read`, `finance.read`                                                                                                | —                  | —                  | Collections, income, tax, deposits, refunds, discounts and penalties, by branch.                      |
| `GET`  | `/reports/analytics`         | `reports.read`, `bookings.read`, `inventory.read`                                                                             | `advanced_reports` | —                  | Best and least used products, peak times, demand, retention. Needs a plan with advanced reports.      |
| `GET`  | `/reports/export`            | `reports.read`                                                                                                                | —                  | 30/10 min per user | One report table as a CSV file. Each download is recorded.                                            |

### Assistant

See [the assistant](../modules/ai-assistant.md). Every route needs the `ai_assistant` plan feature and `ai.use`.

| Method   | Path                              | Access   | Plan feature   | Rate limit         | Purpose                                                             |
| -------- | --------------------------------- | -------- | -------------- | ------------------ | ------------------------------------------------------------------- |
| `GET`    | `/ai/status`                      | `ai.use` | `ai_assistant` | —                  | Whether the assistant is on, what answers it, and questions to try. |
| `POST`   | `/ai/chat`                        | `ai.use` | `ai_assistant` | 30/min per user    | Ask a question. Starts a conversation unless one is given.          |
| `GET`    | `/ai/conversations`               | `ai.use` | `ai_assistant` | —                  | Your own conversations, the latest first.                           |
| `GET`    | `/ai/conversations/:id`           | `ai.use` | `ai_assistant` | —                  | One of your conversations with its messages.                        |
| `DELETE` | `/ai/conversations/:id`           | `ai.use` | `ai_assistant` | —                  | Delete one of your conversations and its messages.                  |
| `POST`   | `/ai/messages/:id/feedback`       | `ai.use` | `ai_assistant` | —                  | Say whether an answer helped.                                       |
| `GET`    | `/ai/recommendations`             | `ai.use` | `ai_assistant` | —                  | Suggestions your role covers, by status.                            |
| `POST`   | `/ai/recommendations/refresh`     | `ai.use` | `ai_assistant` | 10/10 min per user | Work the suggestions out again from the records as they are now.    |
| `POST`   | `/ai/recommendations/:id/resolve` | `ai.use` | `ai_assistant` | —                  | Mark a suggestion dismissed or done. Nothing else changes.          |

### Public site: what the business sets up

Module `storefront`. Picture routes ask for `tenant.read` at the guard; the service then requires `settings.manage` for a logo or banner and `catalog.manage` for a product picture.

| Method   | Path                              | Access            | Plan feature    | Rate limit         | Purpose                                                                                                                                  |
| -------- | --------------------------------- | ----------------- | --------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/storefront/settings`            | `settings.read`   | —               | —                  | The public site: whether it is on, its wording, and what it lacks.                                                                       |
| `PUT`    | `/storefront/settings`            | `settings.manage` | —               | —                  | Switch the public site on or off and change its wording.                                                                                 |
| `POST`   | `/storefront/images`              | `tenant.read`     | —               | —                  | Reserve a place for a logo, banner, or product picture and get the link to send it to. Needs settings.manage or catalog.manage, by kind. |
| `POST`   | `/storefront/images/:id/complete` | `tenant.read`     | —               | —                  | Confirm that a picture arrived, and publish it.                                                                                          |
| `GET`    | `/storefront/images`              | `catalog.read`    | —               | —                  | The pictures of one product.                                                                                                             |
| `PUT`    | `/storefront/images/:id`          | `tenant.read`     | —               | —                  | Change the description or position of a picture.                                                                                         |
| `DELETE` | `/storefront/images/:id`          | `tenant.read`     | —               | —                  | Remove a picture.                                                                                                                        |
| `GET`    | `/storefront/domains`             | `settings.read`   | —               | —                  | Domains of the business that show its public site.                                                                                       |
| `POST`   | `/storefront/domains`             | `settings.manage` | `custom_domain` | —                  | Add a domain. It is used once its DNS record has been verified.                                                                          |
| `POST`   | `/storefront/domains/:id/verify`  | `settings.manage` | `custom_domain` | 20/10 min per user | Look for the DNS record that proves control of a domain.                                                                                 |
| `DELETE` | `/storefront/domains/:id`         | `settings.manage` | —               | —                  | Remove a domain.                                                                                                                         |

### Public site: visitors

No session. `:slug` is the business's public address and is the only thing that selects the business; it resolves only for an active business whose site is switched on (`404 STORE_NOT_FOUND` otherwise). See [customers](../modules/customers.md).

#### Custom domain lookup

| Method | Path                     | Access | Plan feature | Rate limit     | Purpose                                             |
| ------ | ------------------------ | ------ | ------------ | -------------- | --------------------------------------------------- |
| `GET`  | `/store-domains/resolve` | Public | —            | 600/min per IP | Which business a verified custom domain belongs to. |

#### Store

| Method | Path                                 | Access | Plan feature | Rate limit      | Purpose                                                          |
| ------ | ------------------------------------ | ------ | ------------ | --------------- | ---------------------------------------------------------------- |
| `GET`  | `/store/:slug`                       | Public | —            | 240/min per IP  | A business as the public sees it: profile, branches, categories. |
| `GET`  | `/store/:slug/products`              | Public | —            | 240/min per IP  | Products on offer, with search, category, branch and sorting.    |
| `GET`  | `/store/:slug/products/:productSlug` | Public | —            | 240/min per IP  | One product: description, pictures, prices, extras, rules.       |
| `GET`  | `/store/:slug/images/:id`            | Public | —            | 1200/min per IP | Redirects to a short-lived link for a published picture.         |
| `GET`  | `/store/:slug/availability`          | Public | —            | 120/min per IP  | Whether a product can be booked for a period, and why not.       |
| `GET`  | `/store/:slug/calendar`              | Public | —            | 60/min per IP   | One month of a product at a branch, day by day.                  |
| `GET`  | `/store/:slug/slots`                 | Public | —            | 120/min per IP  | The bookable slots of one day for a court, room, or similar.     |
| `POST` | `/store/:slug/quote`                 | Public | —            | 120/min per IP  | Price a rental. Changes nothing.                                 |
| `POST` | `/store/:slug/register`              | Public | —            | 10/hour per IP  | Create a customer account with this business, and sign in.       |

### Customer portal

A signed-in user acting as a customer of the business in the path. No permissions are involved: the service finds the customer record linked to the session's user (`403 CUSTOMER_PROFILE_REQUIRED` without one) and limits every read and write to it. Records of other customers answer `404`.

#### Account, bookings, requests and files

| Method   | Path                                   | Access  | Plan feature | Rate limit         | Purpose                                                                                                                                                           |
| -------- | -------------------------------------- | ------- | ------------ | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/portal/:slug/session`                | Session | —            | —                  | Who is signed in, as this business knows them.                                                                                                                    |
| `POST`   | `/portal/:slug/join`                   | Session | —            | 20/hour per user   | Become a customer of this business with an existing sign-in.                                                                                                      |
| `POST`   | `/portal/:slug/resend-verification`    | Session | —            | 5/hour per user    | Send the email confirmation link again.                                                                                                                           |
| `PUT`    | `/portal/:slug/profile`                | Session | —            | —                  | Change your own name and phone number.                                                                                                                            |
| `POST`   | `/portal/:slug/addresses`              | Session | —            | —                  | Add an address.                                                                                                                                                   |
| `PUT`    | `/portal/:slug/addresses/:id`          | Session | —            | —                  | Change an address.                                                                                                                                                |
| `DELETE` | `/portal/:slug/addresses/:id`          | Session | —            | —                  | Remove an address.                                                                                                                                                |
| `GET`    | `/portal/:slug/dashboard`              | Session | —            | —                  | What is coming up, what is out, and what is owed.                                                                                                                 |
| `GET`    | `/portal/:slug/bookings`               | Session | —            | —                  | Your bookings with this business.                                                                                                                                 |
| `GET`    | `/portal/:slug/bookings/:id`           | Session | —            | —                  | One of your bookings: items, money, rental, agreements, requests.                                                                                                 |
| `POST`   | `/portal/:slug/quote`                  | Session | —            | 120/min per user   | Price a rental for you, with any pricing that applies to you.                                                                                                     |
| `POST`   | `/portal/:slug/bookings`               | Session | —            | 20/hour per user   | Book online. The booking holds its units and waits for the business to confirm.                                                                                   |
| `POST`   | `/portal/:slug/bookings/:id/cancel`    | Session | —            | —                  | Cancel a booking the business has not confirmed yet.                                                                                                              |
| `POST`   | `/portal/:slug/bookings/:id/pay`       | Session | —            | 30/hour per user   | Start an online payment for what the booking owes. Needs an Idempotency-Key header. The payment counts when the gateway confirms it. (`Idempotency-Key` required) |
| `GET`    | `/portal/:slug/requests`               | Session | —            | —                  | What you have asked the business for.                                                                                                                             |
| `POST`   | `/portal/:slug/requests`               | Session | —            | 30/hour per user   | Ask to cancel, move or extend a booking, or ask a question. Staff answer it.                                                                                      |
| `POST`   | `/portal/:slug/requests/:id/withdraw`  | Session | —            | —                  | Take back a request that has not been answered.                                                                                                                   |
| `POST`   | `/portal/:slug/documents/:id/download` | Session | —            | 60/10 min per user | A short-lived link to one of your agreements or receipts.                                                                                                         |
| `POST`   | `/portal/:slug/payments/:id/receipt`   | Session | —            | 30/10 min per user | The receipt for one of your payments.                                                                                                                             |

#### Notifications

| Method | Path                                   | Access  | Plan feature | Rate limit | Purpose                                                       |
| ------ | -------------------------------------- | ------- | ------------ | ---------- | ------------------------------------------------------------- |
| `GET`  | `/portal/:slug/notifications`          | Session | —            | —          | Your messages from this business, newest first.               |
| `GET`  | `/portal/:slug/notifications/summary`  | Session | —            | —          | How many of them are unread.                                  |
| `POST` | `/portal/:slug/notifications/read-all` | Session | —            | —          | Mark every message as read.                                   |
| `POST` | `/portal/:slug/notifications/:id/read` | Session | —            | —          | Mark one message as read.                                     |
| `PUT`  | `/portal/:slug/notification-choice`    | Session | —            | —          | Choose whether to get reminders by email and by text message. |

### Platform administration

Module `platform`. Every route requires a platform administrator and runs on the platform database connection. See [SaaS](../modules/saas.md).

| Method | Path                                 | Access         | Plan feature | Rate limit | Purpose                                                          |
| ------ | ------------------------------------ | -------------- | ------------ | ---------- | ---------------------------------------------------------------- |
| `GET`  | `/platform/dashboard`                | Platform admin | —            | —          | Counts and totals across the platform.                           |
| `GET`  | `/platform/tenants`                  | Platform admin | —            | —          | Businesses, newest first.                                        |
| `GET`  | `/platform/tenants/:id`              | Platform admin | —            | —          | One business with its subscription, usage, and recent invoices.  |
| `POST` | `/platform/tenants/:id/approve`      | Platform admin | —            | —          | Approve a business that is waiting.                              |
| `POST` | `/platform/tenants/:id/suspend`      | Platform admin | —            | —          | Suspend an active business. Its members lose access at once.     |
| `POST` | `/platform/tenants/:id/reactivate`   | Platform admin | —            | —          | Restore a suspended business.                                    |
| `POST` | `/platform/tenants/:id/archive`      | Platform admin | —            | —          | Archive a business: permanent lockout, data kept.                |
| `PUT`  | `/platform/tenants/:id/subscription` | Platform admin | —            | —          | Set a business's plan, interval, extras, and trial end directly. |
| `GET`  | `/platform/plans`                    | Platform admin | —            | —          | Every plan, including hidden and inactive ones.                  |
| `POST` | `/platform/plans`                    | Platform admin | —            | —          | Create a plan.                                                   |
| `PUT`  | `/platform/plans/:id`                | Platform admin | —            | —          | Change a plan. Its key cannot change.                            |
| `GET`  | `/platform/invoices`                 | Platform admin | —            | —          | Subscription invoices across businesses.                         |
| `POST` | `/platform/invoices/:id/payments`    | Platform admin | —            | —          | Record a payment received for an invoice. Idempotent by key.     |
| `POST` | `/platform/invoices/:id/void`        | Platform admin | —            | —          | Void an open invoice that has received no payment.               |
| `GET`  | `/platform/settings`                 | Platform admin | —            | —          | Platform-wide settings.                                          |
| `PUT`  | `/platform/settings`                 | Platform admin | —            | —          | Replace platform-wide settings.                                  |
| `GET`  | `/platform/audit-logs`               | Platform admin | —            | —          | Audit log across every business and the platform.                |
| `POST` | `/platform/billing/run-cycle`        | Platform admin | —            | —          | Run renewals, overdue marking, and expiry now.                   |

## What is not here yet

- **Response schemas in OpenAPI.** Only the health probes declare them. Request rules exist as Zod schemas but are not attached to the handlers' OpenAPI metadata, so the claim in `ARCHITECTURE.md` that OpenAPI is generated from the Zod schemas holds for those two routes only.
- **OpenAPI in production.** The document is not served when `NODE_ENV=production`, and no static copy is exported at build time.
- **A public API channel.** The `api_access` plan feature and the `API` booking channel exist as names; there are no API keys or token-authenticated routes. Every caller is a browser session.
- **Routes for things that were not built**: multi-factor authentication, support tickets, waitlists, booking attachments beyond the document routes, per-category tax, a real payment gateway, an assistant on the public site.
- **A default rate limit.** Routes without a declared limit are unlimited.

## How this document was produced

A script read every file matching `@Controller(` under `apps/api/src/modules`, collected the class-level and handler-level decorators, and printed one row per HTTP handler. Its count (304) equals a plain count of `@Get`, `@Post`, `@Put`, `@Patch` and `@Delete` lines in the same files. When a controller changes, regenerate rather than edit by hand, or treat the controllers as the source of truth.
