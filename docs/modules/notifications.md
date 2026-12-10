# Notifications

Phase 10. Tells customers and staff what happened, by email, text message and inside the application, with a record of every message and every delivery attempt.

Code: `packages/database/src/notifications` (writing, delivery, reminders; shared by API and worker), `apps/api/src/modules/notifications` (inbox, settings, delivery log), `apps/worker/src/processors/notifications.processor.ts`. Catalogue and shared types: `packages/types/src/notifications.ts`. Screens: the bell and `/app/notifications`, `/app/notification-settings`, and Notifications in the customer account.

## What is not here yet

- **A real text-message provider.** `SMS_PROVIDER` is `none` (default) or `log` (development; delivers nothing). With `none`, text messages are recorded as `SKIPPED`. An adapter for an authorised Philippine provider needs an account with one.
- **Support tickets** between a business and the platform.
- **A message when a pending booking expires**, and **push notifications**.
- **Per-branch wording, HTML templates, attachments.** Wording is plain text per business, event and channel.
- **Unsubscribe links in emails.** Customers switch reminders off in their account; messages a booking needs are always sent.
- **Consent records for text messages.** Text messages are off unless the business switches them on; check Data Privacy Act and NTC requirements before using a provider in production.

Sign-in emails (verification, password reset, invitations) do not go through this module: they are always sent, directly.

## How a message travels

1. **Written with the change.** The service that confirms a booking calls `Notifier` inside the same transaction, so a message exists exactly when the change does. A failure to write a message is logged and never undoes the change (it is isolated in a savepoint).
2. **One row per person and channel**, with a unique key made of business, event, record, occurrence, channel and person. The same event cannot be written twice.
3. **In-app messages are complete at once.** Email and text rows wait as `PENDING`.
4. **The worker delivers** every 15 seconds: it claims waiting rows (`FOR UPDATE SKIP LOCKED`, with a five-minute lease so a crashed run does not lose them), sends, and records the attempt in `notification_logs`, which the application's database role cannot update.
5. **Failures are retried** after 1, 5, 15 and 60 minutes; after five attempts the message is `FAILED`. Staff with `notifications.manage` can send a failed or skipped message again from the log.

## Events

| To customers (email and in-app by default; text optional)                                                                                                                             | To staff (in-app by default; some also email)                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Booking received, confirmed, cancelled; payment received, failed; upcoming rental reminder; return due reminder; rental overdue; return completed; deposit refunded; request answered | New online booking; booking cancelled by the customer; new customer request; rental overdue; maintenance assigned; customer document expiring; subscription expiring or trial ending; subscription payment failed |

Staff receive an event only if they are an active member holding the event's permission (for example `billing.read` for subscription messages) and can reach the branch concerned. `maintenance.assigned` goes to the assignee only.

Reminders are written by the worker every five minutes (`queueReminders`): bookings starting within the business's reminder time (24 hours by default, 1 to 168), rentals due within it, rentals past due (customer and staff, once per due time, so an extension is reminded again), customer documents expiring within 14 days, trials ending within 3 days. Billing trouble is raised by the billing run.

## What a business and a person can choose

- **Business switches** per event and channel (`notifications.manage`).
- **Own wording** per event and channel, with `{{name}}` placeholders. Only the names the event provides are accepted; values are inserted as text, never as templates, and email HTML is escaped. Preview shows example values; reset returns to the built-in wording.
- **Each staff member** can switch off, for themselves, anything they would receive.
- **Each customer** can switch off reminder emails and reminder texts. This applies only to the two reminders.

## Reading messages

- Staff: `GET /notifications/inbox` and friends return only rows addressed to the signed-in user in the current business.
- Customers: `GET /portal/:slug/notifications` returns only rows for the customer record linked to the signed-in account at that business.
- The delivery log (`notifications.read`) shows recipients and message text for the caller's business only.

Message links are paths inside the application; the screens follow them only when they are plain in-app paths. Worker logs carry counts, never recipients or text.

## Housekeeping

A daily worker job removes expired idempotency keys, processed webhook events older than 90 days, and delivery attempt logs older than a year.

## Tests

`apps/api/test/notifications.integration.spec.ts` (9 tests): each booking, payment, return, refund, request and maintenance event writes its rows; delivery with retry, give-up, manual resend and skipped text messages; switches, wording, preview and reset; per-person preferences; inbox boundaries between colleagues, businesses and customers; reminders written once, reminder choice respected, extension reminded again; document, trial and billing warnings. Unit tests cover the catalogue, template rendering, email escaping, retry delays and request rules.
