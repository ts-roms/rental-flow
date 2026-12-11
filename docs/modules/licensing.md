# Deployment mode and licensing

How one codebase runs both as the hosted service and on a customer's own server, and how a self-hosted installation is licensed. Installing and operating one is in [On-premises installation](../deployment/on-premises.md).

## Deployment mode

`DEPLOYMENT_MODE` is `cloud` (the default) or `onprem`, validated with the rest of the environment in `packages/config/src/env.ts`. Leaving it out changes nothing: the hosted service behaves exactly as before.

`onprem` means one business on its own server:

- **No public sign-up and no subscription billing.** Routes marked `@CloudOnly()` answer `404 NOT_AVAILABLE_ON_PREMISES`: `POST /auth/register`, `GET /public/plans`, the business's plan list, invoices, plan change, cancel and resume, and the platform administrator's plans, invoices, business approval, subscription editing and billing run. The worker does not schedule the billing cycle. `GET /billing` stays: it reports limits and usage.
- **The licence decides.** Features, limits and whether the business may change data come from the installed licence.
- Routes marked `@OnPremisesOnly()` (the licence routes) answer `404 ON_PREMISES_ONLY` on the hosted service.

Both decorators are enforced first in `AuthGuard`, before authentication, so a switched-off route gives nothing away. `GET /api/v1/deployment` is public and returns `{ "mode": "cloud" | "onprem" }`, which is what the sign-in page needs to hide the sign-up link. A signed-in session also carries `deployment` (the mode, and on-premises the licence notice) in `GET /auth/me`. The web application uses these for display only; every rule above is enforced by the API.

## One code path for entitlements

Nothing that checks a feature or a limit knows about licences. `packages/database/src/saas/entitlements.ts` holds a process-wide _entitlement source_:

| Function                             | Hosted (no source registered) | On-premises (the licence is the source)                  |
| ------------------------------------ | ----------------------------- | -------------------------------------------------------- |
| `entitledFeatures(planFeatures)`     | the plan's features           | the licence's features; none without a usable licence    |
| `entitledLimits(planLimits)`         | the plan's limits             | the licence's limits; zero without a usable licence      |
| `entitledStatus(subscriptionStatus)` | the subscription's status     | `ACTIVE` when the licence is usable, otherwise `EXPIRED` |

`PrincipalService`, `EntitlementsService`, the storefront access check, the billing overview and the notification sender call these instead of reading the plan directly. So `@RequireFeature`, the limit checks and the read-only guard are the same code in both modes and answer with the same statuses:

| Refusal                  | Status and code             | On-premises wording                                  |
| ------------------------ | --------------------------- | ---------------------------------------------------- |
| Feature not included     | `403 FEATURE_NOT_IN_PLAN`   | "Your licence does not include this feature."        |
| Limit reached            | `409 PLAN_LIMIT_REACHED`    | "Your licence allows …"                              |
| Changing data, read-only | `402 SUBSCRIPTION_INACTIVE` | Says the licence is missing, expired or not accepted |

The API registers the source in `LicenceService` (`apps/api/src/modules/licence`) and re-reads the licence every 30 seconds; the worker does the same every 60 seconds. A newly installed licence therefore takes effect without a restart.

The business's subscription row is still created on-premises, the same way registration creates one, because other code expects it; its plan and status decide nothing there.

## The licence file

One line of text:

```
RENTFLOW-LICENCE-1.<payload>.<signature>
```

`payload` is base64url JSON; `signature` is an Ed25519 signature over everything before the last dot. Nothing in it is secret. It says:

| Field                    | Meaning                                                                                |
| ------------------------ | -------------------------------------------------------------------------------------- |
| `id`, `kid`              | The licence's own id, and which signing key signed it                                  |
| `customer`               | Name and the supplier's reference                                                      |
| `edition`                | A label for people ("Professional"). Decides nothing                                   |
| `issuedAt`, `notBefore`  | Not usable before `notBefore`                                                          |
| `expiresAt`, `graceDays` | Expiry, and how many days after it everything still works (default 14, at most 90)     |
| `features`               | Feature keys from `FEATURES` in `packages/types/src/saas.ts`; unknown keys are ignored |
| `limits`                 | Users, branches, bookings per month, storage; `null` is unlimited                      |

Verification (`packages/licensing/src/verify.ts`) is offline: the application holds only public keys. A licence that is malformed, signed by a key this build does not trust, altered after signing, or whose content is not a valid payload is rejected, each with its own reason.

### States

| State           | When                                   | The business                                       | Notice                                    |
| --------------- | -------------------------------------- | -------------------------------------------------- | ----------------------------------------- |
| `VALID`         | More than 30 days before expiry        | Works                                              | None                                      |
| `EXPIRING`      | 30 days or fewer before expiry         | Works                                              | Banner with the days left                 |
| `GRACE`         | Expired, within the grace period       | Works                                              | Warning with the day it becomes read-only |
| `EXPIRED`       | After the grace period                 | Read-only: everything can be seen, nothing changed | Error banner                              |
| `NOT_YET_VALID` | Before `notBefore`                     | Read-only                                          | Error banner                              |
| `MISSING`       | Nothing installed (a new installation) | Read-only                                          | Error banner                              |
| `INVALID`       | The stored text no longer verifies     | Read-only                                          | Error banner                              |

Read-only is the behaviour a lapsed subscription already had on the hosted service: reading, signing in and exporting keep working, so a customer whose licence has run out can still get at their records.

Banners show to staff in the application and to the administrator; the "Licence & usage" page under the business's settings shows what the licence allows and what is used.

### Storage, and the clock

The signed text is stored as it is in `platform_settings` (key `licence`) and verified again each time it is read, so editing the database cannot extend a licence. No migration was needed.

A second key, `licence.clock`, records the latest time the application has seen, written at most hourly. The licence is judged against the later of the server's clock and that record, so setting the clock back does not revive an expired licence. When the clock is more than a day behind the record, the Licence page says so. This is a deterrent, not proof: someone with control of the server and the database can remove the record.

### Installing a licence

- **Administrator's Licence page** (`/admin/licence`): choose the file or paste the text. `GET` and `POST /api/v1/platform/licence`, platform administrator only.
- **On the server:** `./install.sh --licence FILE`, which runs `apps/api/src/cli/install-licence.ts` inside the API container.

Both go through `LicenceService.install`. A licence that does not verify, has already expired, or is not valid yet is refused (`422 LICENCE_REJECTED`) and the one in place stays. Each installation writes the audit entry `platform.licence_installed`.

## Signing keys

The private key signs licences and exists only with the supplier. **It is never in the repository, in an image or on a customer's server.** `packages/licensing/src/keys.ts` lists the public keys a build trusts, by key id:

- `PRODUCTION_PUBLIC_KEYS` — trusted always. **Empty in the repository today**: no production key has been created yet. Until one is added, a production build accepts no licence, and `build-bundle.sh` refuses to build.
- The development key `dev-only` — its private half is committed in `packages/licensing/src/dev-key.ts`, clearly marked, so tests and local trials can issue licences. It is trusted only when `NODE_ENV` is `development` or `test`. A production build rejects licences signed with it.

Creating the production key, once:

```
pnpm --filter @rentflow/licensing build
pnpm --filter @rentflow/licensing licence keygen --kid 2027-01 --out /somewhere/safe/rentflow-licence-2027-01.pem
```

It prints the public key. Add it to `PRODUCTION_PUBLIC_KEYS` under that key id, commit, and build the customer images from that commit. Keep the private key file offline and backed up; whoever holds it can issue licences, and if it is lost no further licence can be issued for the builds that trust it.

Replacing a key: add the new public key beside the old one and issue new licences with the new key id. Builds that list both accept both. Remove the old one from a later release to stop accepting licences signed with it.

## Issuing a licence

```
pnpm --filter @rentflow/licensing licence issue \
  --key /somewhere/safe/rentflow-licence-2027-01.pem --kid 2027-01 \
  --customer "Acme Rentals" --reference CONTRACT-17 --edition Professional \
  --expires 2027-12-31 --features all --max-users 25 --max-branches 3 \
  --out acme.lic
```

A limit left out is unlimited. `--features` takes `all` or a comma-separated list of feature keys. `--grace-days` changes the 14 days. `licence inspect acme.lic` shows what a file says and whether this build accepts it. `--dev` signs with the development key instead of `--key`/`--kid`, for local use.

## Tests

- `packages/licensing/src/licence.spec.ts` (31): a valid licence, tampered payload and signature, wrong key, unknown key id, the development key refused in production, malformed text, invalid payloads, every state and its boundaries.
- `packages/config/src/env.spec.ts`: the mode defaults to `cloud` and rejects other values.
- `apps/api/test/licence.integration.spec.ts` (32), against the real database with the mode overridden per suite: on-premises without a licence is read-only; installing one enables its features and limits and nothing else; tampered, expired, wrong-key and not-yet-valid licences are refused; grace and expiry; the clock record; cloud-only routes answer 404; only the platform administrator reaches the licence; and in cloud mode the licence routes answer 404 while sign-up, plans and plan-based entitlements work as before.

## Not done

- **No tie to one server.** A licence file works on any installation of a build that trusts its key. Binding it to an installation id is a possible next step.
- **No online activation or revocation.** By design the check is offline; a licence cannot be withdrawn before it expires.
- **No email before expiry.** The notices are in the application only.
- **One business per installation** is what `install.sh` sets up and what the Licence page reports; the licence does not itself count businesses.
