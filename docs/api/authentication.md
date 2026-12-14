# Authentication and authorisation

All paths are under `/api/v1`. Interactive documentation is at `/api/docs` outside production.

## Session model

| Item          | Detail                                                                                              |
| ------------- | --------------------------------------------------------------------------------------------------- |
| Access token  | JWT (HS256), 15 minutes, cookie `rf_access` (`HttpOnly`, `SameSite=Lax`, path `/`)                  |
| Refresh token | 256-bit random value, 30 days, cookie `rf_refresh` (`HttpOnly`, path `/api/v1/auth`); stored hashed |
| CSRF token    | HMAC of the session ID, returned as `csrfToken` in every session response                           |

Cookies are `Secure` when `APP_URL` is `https://`. The access token carries only the user and session IDs. Tenant, roles, and permissions are read from the database on each request.

Clients must:

1. send cookies (`credentials: 'include'`);
2. send `X-CSRF-Token` on every non-GET request made while signed in;
3. on `401`, call `POST /auth/refresh` once and retry. `@rentflow/sdk` does all three.

### Refresh rotation

Each refresh token works once. Using it returns a new one. If a used token is presented again:

- within 10 seconds: `401 REFRESH_IN_PROGRESS`, nothing is revoked (two tabs refreshing at once);
- later: the session is revoked, a `REFRESH_TOKEN_REUSED` security event is recorded, and the answer is `401 REFRESH_TOKEN_REUSED`.

Rotation does not extend the session beyond its original 30 days.

### Staff sign-in rules

Each business sets two rules for its staff in **Settings → Sign-in** (`GET`/`PUT /business/sign-in-rules`, `settings.read`/`settings.manage`). They apply to sessions acting in a business. Customers on a public booking site and platform administrators act in no business, so the rules never reach them.

| Rule                   | Default    | Effect                                                                                                                                                                                                                            |
| ---------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One session per person | On         | Signing in (or switching into the business) ends the person's other staff sessions, with reason `signed_in_elsewhere` and a `SESSIONS_REPLACED` security event. The other device's next refresh answers `401 SIGNED_IN_ELSEWHERE` |
| Idle time-out          | 15 minutes | 30 seconds to 24 hours, or never. A session nobody has used for that long is ended on its next request (reason `idle`); its refresh answers `401 IDLE_TIMEOUT`                                                                    |

**What counts as use.** `sessions.last_active_at` moves only when the app calls `POST /auth/activity`, which it does when the person types, clicks, scrolls or touches the page: at most every third of the time-out, between 5 and 60 seconds. Background requests (polling, data loading, refresh) do not move it. The server allows that reporting interval plus 5 seconds on top of the time-out, so a report still in flight does not sign anyone out. An ended session cannot be brought back by reporting use.

**In the app.** All tabs share the last use through `localStorage`. Before the time-out (a minute, or half the time-out when shorter) the app asks "Are you still there?" with a countdown; only its button keeps the session. At the time-out the app signs out and opens `/login?reason=idle`. A session ended by a sign-in elsewhere opens `/login?reason=elsewhere`. The sign-in page says which happened.

**Changing the rules** ends no session that is already open: a new time-out applies from each session's next request, and one session per person from the next sign-in.

## Endpoints

Session-returning endpoints answer with `AuthContext`: `sessionId`, `user`, `tenant`, `roles`, `permissions`, `memberships`, `idleTimeoutSeconds` (null when no time-out applies), `csrfToken`.

| Method and path                  | Auth    | Purpose                                                 |
| -------------------------------- | ------- | ------------------------------------------------------- |
| `POST /auth/register`            | Public  | Create a business and its owner; signs in               |
| `POST /auth/login`               | Public  | Sign in                                                 |
| `POST /auth/refresh`             | Cookie  | Rotate the refresh token                                |
| `POST /auth/logout`              | Public  | End the session (works with an expired access token)    |
| `GET /auth/me`                   | Session | Current session                                         |
| `POST /auth/activity`            | Session | The person is using the app: restarts the idle time-out |
| `POST /auth/switch-tenant`       | Session | Act in another business the user belongs to             |
| `POST /auth/verify-email`        | Public  | Confirm an address with the emailed token               |
| `POST /auth/resend-verification` | Session | Send the verification email again                       |
| `POST /auth/forgot-password`     | Public  | Always `204`; emails a reset link if the account exists |
| `POST /auth/reset-password`      | Public  | Set a new password; ends every session                  |
| `POST /auth/change-password`     | Session | Change password; ends every other session               |
| `GET /auth/sessions`             | Session | Signed-in devices                                       |
| `DELETE /auth/sessions`          | Session | Sign out every other device                             |
| `DELETE /auth/sessions/:id`      | Session | Sign out one device                                     |
| `GET /auth/invitations/:token`   | Public  | Preview an invitation                                   |
| `POST /auth/invitations/accept`  | Public  | Accept an invitation; signs in                          |

| Method and path                                       | Permission       |
| ----------------------------------------------------- | ---------------- |
| `GET /members`, `GET /invitations`                    | `members.read`   |
| `PUT /members/:id/roles`, `PATCH /members/:id/status` | `members.update` |
| `DELETE /members/:id`                                 | `members.remove` |
| `POST /invitations`, `DELETE /invitations/:id`        | `members.invite` |
| `GET /roles`, `GET /permissions`                      | `roles.read`     |
| `POST /roles`, `PUT /roles/:id`, `DELETE /roles/:id`  | `roles.manage`   |
| `GET /audit-logs`                                     | `audit.read`     |

## Passwords and lockout

- Argon2id (19 MiB, 2 passes), salted, stored as a PHC string.
- Policy: 10 to 128 characters, a letter and a number, not on the common list, not containing the email name.
- Five wrong passwords lock the account for 15 minutes. A locked account, a wrong password, and an unknown email all answer `401 INVALID_CREDENTIALS` with the same message.
- Token lifetimes: email verification 24 hours, password reset 1 hour, invitation 7 days. All single-use and stored hashed.

## Rate limits

Fixed windows in Redis. If Redis is unavailable these endpoints answer `503` rather than run unlimited. `429` responses carry `Retry-After`.

| Endpoint                   | Limit                                           |
| -------------------------- | ----------------------------------------------- |
| Login                      | 30 per 5 min per IP; 10 per 15 min per IP+email |
| Register                   | 10 per hour per IP                              |
| Forgot password            | 10 per 15 min per IP; 3 per hour per IP+email   |
| Reset, verify email        | 20 and 30 per 15 min per IP                     |
| Refresh                    | 120 per minute per IP                           |
| Resend verification        | 3 per 15 min per user                           |
| Change password            | 10 per 15 min per user                          |
| Activity                   | 60 per minute per user                          |
| Invitation preview, accept | 30 and 20 per 15 min per IP                     |

Set `TRUST_PROXY` to the number of reverse proxies in front of the API, or every client shares the proxy's IP.

## Authorisation rules

- Routes require a session unless marked `@Public()`. Permissions are declared with `@RequirePermissions(...)` and checked by permission, never by role name.
- **Grant rule.** A person can assign, remove, invite to, edit, or delete only roles whose permissions they hold themselves, and can suspend or remove only members with no more access than their own. Otherwise `403 CANNOT_GRANT`.
- `tenant.manage_owners` exists only on the Owner role and cannot be put in a custom role.
- **Last owner.** The last active owner cannot be demoted, suspended, or removed (`409 LAST_OWNER`). The check locks the owner role row, so two owners acting on each other at once cannot both succeed.
- Built-in roles cannot be renamed or deleted (`409 SYSTEM_ROLE`). Their permissions can be changed with `PUT /roles/:id/permissions` and put back with `POST /roles/:id/reset` by anyone holding `roles.manage`, on every plan, except for Owner, Administrator and Customer. A custom role in use cannot be deleted (`409 ROLE_IN_USE`).

## Error codes

`INVALID_CREDENTIALS`, `SESSION_EXPIRED`, `SIGNED_IN_ELSEWHERE`, `IDLE_TIMEOUT`, `REFRESH_TOKEN_REUSED`, `REFRESH_IN_PROGRESS`, `CSRF_FAILED`, `ORIGIN_NOT_ALLOWED`, `EMAIL_TAKEN`, `TOKEN_INVALID`, `TENANT_UNAVAILABLE`, `NO_TENANT_CONTEXT`, `PERMISSION_DENIED`, `CANNOT_GRANT`, `LAST_OWNER`, `ROLE_IN_USE`, `SYSTEM_ROLE`, plus the general codes in `@rentflow/types`.

## Not implemented yet

Multi-factor authentication, branch-scoped role assignments, and platform-administrator endpoints.
