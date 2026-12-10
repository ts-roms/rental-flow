# Multi-tenancy

RentFlow uses one database and one schema for all tenants. Every tenant-owned row carries `tenant_id`.

## Model

- A **user** is a person with one email and one password, independent of any business.
- A **tenant** is a business.
- A **membership** joins a user to a tenant and has a status (`ACTIVE`, `SUSPENDED`). One user can belong to several tenants and switch between them.
- **Roles** belong to a tenant. Each new tenant receives its own copy of the nine built-in roles (`is_system`), and can add custom roles. Roles are assigned to memberships, not to users.
- **Permissions** are a fixed catalogue defined in `packages/types/src/access.ts`. `pnpm db:seed` copies the catalogue into the database and brings every tenant's built-in roles in line with the templates. Run it after every deploy that changes them.
- `SUPER_ADMIN` is the `is_platform_admin` flag on a user, not a tenant role.

## Request flow

1. `AuthGuard` verifies the access cookie and loads the session from the database.
2. `PrincipalService` resolves the tenant, membership, and permissions for that session.
3. The principal is stored in the request context (AsyncLocalStorage).
4. Services call `TenantDb.run((tx, tenantId) => …)`. The transaction is scoped to the tenant by row-level security.

See [tenant isolation](../security/tenant-isolation.md) for the guarantees and tests, and [authentication](../api/authentication.md) for sessions and permissions.

## Adding a tenant-owned table

1. Add `tenant_id uuid NOT NULL` and, where it references another tenant table, a composite foreign key on `(tenant_id, …)`.
2. In the migration: `ENABLE` and `FORCE ROW LEVEL SECURITY`, and create the `tenant_isolation` policy (`USING` and `WITH CHECK` on `tenant_id = app_current_tenant_id()`).
3. Access it only through `TenantDb`, and filter by `tenantId` in the repository.
4. Run `pnpm test:integration`. The schema check in the tenant-isolation suite fails if step 2 was missed.

## Public tenant routing

Each tenant has a unique `slug`: the address of its public booking site (`/business-name`). A business can also verify domains of its own (`tenant_domains`), which resolve to the same slug.

Requests to the public site and the customer portal carry no tenant in the session, so the tenant comes from the address, in one place: `StoreAccess.resolve(slug)`. It answers only for a tenant that is `ACTIVE` and has switched its site on, and everything after it runs in that tenant's transaction as an actor with no permissions. The address chooses which public site is shown; it never grants access to anything that is not public. A customer's access to their own records comes from their sign-in and the `customers.user_id` link, checked on every request.

See [the public site and customer portal](../modules/customers.md).
