import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Browser, bootTestApp, inviteAndAccept, uniqueEmail, type TestApp } from './harness.js';

/**
 * Two businesses, A and B. Everything here asks one question from a different
 * angle: can A see or change anything that belongs to B?
 */
describe('tenant isolation', () => {
  let t: TestApp;
  let a: Browser;
  let b: Browser;
  let tenantA: string;
  let tenantB: string;
  let bRoleId: string;
  let bCustomRoleId: string;
  let bMembershipId: string;
  let bInvitationId: string;
  let bOwnerEmail: string;

  beforeAll(async () => {
    t = await bootTestApp();
    a = new Browser(t);
    await a.register('Isolation A Rentals');
    b = new Browser(t);
    bOwnerEmail = (await b.register('Isolation B Rentals')).email;
    tenantA = a.context!.tenant!.id;
    tenantB = b.context!.tenant!.id;

    const bRoles = (await b.get('/roles').expect(200)).body.data as { id: string; key: string }[];
    bRoleId = bRoles.find((role) => role.key === 'STAFF')!.id;
    bCustomRoleId = (await b.post('/roles', { name: 'B Secret Role', permissions: [] })).body.data
      .id;
    bMembershipId = (await inviteAndAccept(t, b, 'STAFF')).membershipId;
    bInvitationId = (
      await b.post('/invitations', { email: uniqueEmail('b-pending'), roleId: bRoleId })
    ).body.data.id;
  });
  beforeEach(() => t.resetRateLimits());
  afterAll(() => t?.close());

  describe('through the API', () => {
    it("lists only the caller's own members, roles, invitations, and audit entries", async () => {
      const members = (await a.get('/members').expect(200)).body.data;
      expect(members).toHaveLength(1);
      expect(members.map((m: { email: string }) => m.email)).not.toContain(bOwnerEmail);

      const roles = (await a.get('/roles').expect(200)).body.data as { id: string; name: string }[];
      expect(roles.map((role) => role.id)).not.toContain(bRoleId);
      expect(roles.map((role) => role.name)).not.toContain('B Secret Role');

      expect((await a.get('/invitations').expect(200)).body.data).toEqual([]);

      const audit = (await a.get('/audit-logs?pageSize=100').expect(200)).body.data;
      expect(audit.length).toBeGreaterThan(0);
      const bEntityIds = new Set([bCustomRoleId, bMembershipId, bInvitationId, tenantB]);
      expect(audit.some((entry: { entityId: string }) => bEntityIds.has(entry.entityId))).toBe(
        false,
      );
    });

    it("answers 'not found' for another business's records, as if they did not exist", async () => {
      const aRoles = (await a.get('/roles').expect(200)).body.data as { id: string; key: string }[];
      const aStaff = aRoles.find((role) => role.key === 'STAFF')!.id;

      const attempts = await Promise.all([
        a.put(`/members/${bMembershipId}/roles`, { roleIds: [aStaff] }),
        a.patch(`/members/${bMembershipId}/status`, { status: 'SUSPENDED' }),
        a.delete(`/members/${bMembershipId}`),
        a.put(`/roles/${bCustomRoleId}`, { name: 'Taken Over', permissions: [] }),
        a.delete(`/roles/${bCustomRoleId}`),
        a.delete(`/invitations/${bInvitationId}`),
      ]);
      for (const response of attempts) {
        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe('NOT_FOUND');
      }

      // And nothing in B changed.
      const bRoles = (await b.get('/roles').expect(200)).body.data as {
        id: string;
        name: string;
      }[];
      expect(bRoles.find((role) => role.id === bCustomRoleId)!.name).toBe('B Secret Role');
      const bMembers = (await b.get('/members').expect(200)).body.data as {
        id: string;
        status: string;
      }[];
      expect(bMembers.find((member) => member.id === bMembershipId)!.status).toBe('ACTIVE');
      const bInvitations = (await b.get('/invitations').expect(200)).body.data as {
        id: string;
        status: string;
      }[];
      expect(bInvitations.find((i) => i.id === bInvitationId)!.status).toBe('PENDING');
    });

    it("cannot use another business's role in its own records", async () => {
      const invite = await a.post('/invitations', { email: uniqueEmail(), roleId: bRoleId });
      expect(invite.status).toBe(422);

      const self = (await a.get('/members').expect(200)).body.data[0];
      const assign = await a.put(`/members/${self.id}/roles`, { roleIds: [bRoleId] });
      expect(assign.status).toBe(422);
    });

    it('cannot switch into a business it does not belong to', async () => {
      const response = await a.post('/auth/switch-tenant', { tenantId: tenantB });
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('TENANT_UNAVAILABLE');
      expect((await a.me()).body.data.tenant.id).toBe(tenantA);
    });

    it('ignores a tenant ID supplied by the client', async () => {
      const response = await a
        .get(`/members?tenantId=${tenantB}`)
        .set('X-Tenant-Id', tenantB)
        .expect(200);
      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].isSelf).toBe(true);
    });
  });

  describe('in the database (row-level security), independent of application code', () => {
    const asTenant = <T>(
      tenantId: string | null,
      work: (tx: Parameters<Parameters<TestApp['appDb']['$transaction']>[0]>[0]) => Promise<T>,
    ): Promise<T> =>
      t.appDb.$transaction(async (tx) => {
        if (tenantId) await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
        return work(tx);
      });

    it('returns no tenant rows at all when no tenant is set', async () => {
      const counts = await asTenant(null, async (tx) => [
        await tx.tenant.count(),
        await tx.tenantMembership.count(),
        await tx.role.count(),
        await tx.rolePermission.count(),
        await tx.userRole.count(),
        await tx.userInvitation.count(),
        await tx.auditLog.count(),
      ]);
      expect(counts).toEqual([0, 0, 0, 0, 0, 0, 0]);
    });

    it('shows only the current tenant, even to a query that asks for another', async () => {
      const result = await asTenant(tenantA, async (tx) => ({
        tenants: (await tx.tenant.findMany({ select: { id: true } })).map((row) => row.id),
        roleTenants: new Set(
          (await tx.role.findMany({ select: { tenantId: true } })).map((row) => row.tenantId),
        ),
        bRolesAskedFor: await tx.role.count({ where: { tenantId: tenantB } }),
        bMembers: await tx.tenantMembership.count({ where: { tenantId: tenantB } }),
        bAudit: await tx.auditLog.count({ where: { tenantId: tenantB } }),
        bRoleById: await tx.role.findUnique({ where: { id: bCustomRoleId } }),
      }));
      expect(result.tenants).toEqual([tenantA]);
      expect([...result.roleTenants]).toEqual([tenantA]);
      expect(result.bRolesAskedFor).toBe(0);
      expect(result.bMembers).toBe(0);
      expect(result.bAudit).toBe(0);
      expect(result.bRoleById).toBeNull();
    });

    it("cannot write into another tenant or change another tenant's rows", async () => {
      await expect(
        asTenant(tenantA, (tx) =>
          tx.role.create({ data: { tenantId: tenantB, key: 'CUSTOM_PLANTED', name: 'Planted' } }),
        ),
      ).rejects.toThrow(/row-level security/i);

      await expect(
        asTenant(tenantA, (tx) =>
          tx.auditLog.create({
            data: { tenantId: tenantB, action: 'forged', entityType: 'tenant' },
          }),
        ),
      ).rejects.toThrow(/row-level security/i);

      const changed = await asTenant(tenantA, async (tx) => ({
        updated: (
          await tx.role.updateMany({ where: { id: bCustomRoleId }, data: { name: 'Hijacked' } })
        ).count,
        deleted: (await tx.tenantMembership.deleteMany({ where: { id: bMembershipId } })).count,
      }));
      expect(changed.updated).toBe(0);
      expect(changed.deleted).toBe(0);
    });

    it('cannot move its own row into another tenant', async () => {
      const created = await a.post('/roles', { name: 'Stay Home', permissions: [] });
      await expect(
        asTenant(tenantA, (tx) =>
          tx.role.update({ where: { id: created.body.data.id }, data: { tenantId: tenantB } }),
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it('does not carry the tenant setting over to the next use of the connection', async () => {
      await asTenant(tenantA, (tx) => tx.role.count());
      const rows = await t.appDb.$queryRaw<{ tenant: string | null }[]>`
        SELECT NULLIF(current_setting('app.tenant_id', true), '') AS tenant`;
      expect(rows[0]!.tenant).toBeNull();
      expect(await t.appDb.role.count()).toBe(0);
    });

    it('cannot read identity secrets or session tables at all', async () => {
      await expect(t.appDb.session.count()).rejects.toThrow(/permission denied/i);
      await expect(t.appDb.refreshToken.count()).rejects.toThrow(/permission denied/i);
      await expect(t.appDb.verificationToken.count()).rejects.toThrow(/permission denied/i);
      await expect(t.appDb.loginHistory.count()).rejects.toThrow(/permission denied/i);
      await expect(t.appDb.securityEvent.count()).rejects.toThrow(/permission denied/i);
      await expect(t.appDb.$queryRaw`SELECT password_hash FROM users LIMIT 1`).rejects.toThrow(
        /permission denied/i,
      );
      await expect(t.appDb.$executeRaw`UPDATE users SET is_platform_admin = true`).rejects.toThrow(
        /permission denied/i,
      );
    });

    it('sees only the people connected to the current business', async () => {
      const emails = async (tenantId: string | null) =>
        (await asTenant(tenantId, (tx) => tx.user.findMany({ select: { email: true } }))).map(
          (user) => user.email,
        );
      const ownerA = a.context!.user.email;
      const ownerB = b.context!.user.email;
      expect(await emails(null)).toEqual([]);
      const seenByA = await emails(tenantA);
      expect(seenByA).toContain(ownerA);
      expect(seenByA).not.toContain(ownerB);
      const seenByB = await emails(tenantB);
      expect(seenByB).toContain(ownerB);
      expect(seenByB).not.toContain(ownerA);
      // Not even by asking for the other owner by address.
      expect(await asTenant(tenantA, (tx) => tx.user.count({ where: { email: ownerB } }))).toBe(0);
    });

    it('cannot change the permission catalogue, tenants, or audit history', async () => {
      await expect(
        t.appDb.permission.create({ data: { key: 'x.y', module: 'x', description: 'x' } }),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        asTenant(tenantA, (tx) =>
          tx.tenant.update({ where: { id: tenantA }, data: { status: 'ARCHIVED' } }),
        ),
      ).rejects.toThrow(/permission denied/i);
      await expect(asTenant(tenantA, (tx) => tx.auditLog.deleteMany({}))).rejects.toThrow(
        /permission denied/i,
      );
    });

    it('every table with a tenant_id column is protected: forced RLS, or no access for the app role', async () => {
      const rows = await t.platform.$queryRaw<
        { table_name: string; rls: boolean; forced: boolean; app_can_read: boolean }[]
      >`
        SELECT c.relname::text AS table_name,
               c.relrowsecurity AS rls,
               c.relforcerowsecurity AS forced,
               has_table_privilege('rentflow_app', c.oid, 'SELECT') AS app_can_read
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_attribute att ON att.attrelid = c.oid AND att.attname = 'tenant_id' AND NOT att.attisdropped
        WHERE n.nspname = 'public' AND c.relkind = 'r'
        ORDER BY 1`;
      expect(rows.length).toBeGreaterThanOrEqual(7);
      const unprotected = rows.filter((row) => row.app_can_read && !(row.rls && row.forced));
      expect(unprotected).toEqual([]);

      // Every RLS table has a policy that applies to all commands.
      const policies = await t.platform.$queryRaw<{ tablename: string; cmd: string }[]>`
        SELECT tablename::text, cmd::text FROM pg_policies WHERE schemaname = 'public'`;
      for (const row of rows.filter((candidate) => candidate.rls)) {
        expect(
          policies.some((policy) => policy.tablename === row.table_name && policy.cmd === 'ALL'),
          row.table_name,
        ).toBe(true);
      }
    });
  });
});
