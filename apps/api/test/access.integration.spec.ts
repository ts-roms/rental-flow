import { syncAccessCatalogue } from '@rentflow/database';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  Browser,
  PASSWORD,
  bootTestApp,
  inviteAndAccept,
  uniqueEmail,
  type TestApp,
} from './harness.js';

interface Role {
  id: string;
  key: string;
  name: string;
  isSystem: boolean;
  permissions: string[];
  memberCount: number;
}
interface Member {
  id: string;
  email: string;
  status: string;
  isSelf: boolean;
  roles: { key: string }[];
}

describe('roles, members, and invitations', () => {
  let t: TestApp;
  let owner: Browser;
  let ownerEmail: string;
  let roles: Role[];
  const role = (key: string): Role => roles.find((candidate) => candidate.key === key)!;
  const members = async (browser: Browser): Promise<Member[]> =>
    (await browser.get('/members').expect(200)).body.data;

  beforeAll(async () => {
    t = await bootTestApp();
    owner = new Browser(t);
    ownerEmail = (await owner.register('Access Rules Rentals')).email;
    roles = (await owner.get('/roles').expect(200)).body.data;
  });
  beforeEach(() => t.resetRateLimits());
  afterAll(() => t?.close());

  describe('a new business', () => {
    it('has the nine built-in roles with the owner as the only member', async () => {
      expect(roles.map((r) => r.key).sort()).toEqual(
        [
          'ACCOUNTANT',
          'BRANCH_MANAGER',
          'CASHIER',
          'CUSTOMER',
          'INVENTORY_MANAGER',
          'RENTAL_MANAGER',
          'STAFF',
          'TENANT_ADMIN',
          'TENANT_OWNER',
        ].sort(),
      );
      expect(roles.every((r) => r.isSystem)).toBe(true);
      expect(role('TENANT_OWNER').permissions).toContain('tenant.manage_owners');
      expect(role('TENANT_ADMIN').permissions).not.toContain('tenant.manage_owners');
      expect(role('CUSTOMER').permissions).toEqual([]);

      const list = await members(owner);
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ email: ownerEmail, isSelf: true, status: 'ACTIVE' });
    });

    it('lists the permission catalogue', async () => {
      const response = await owner.get('/permissions').expect(200);
      const keys = response.body.data.map((permission: { key: string }) => permission.key);
      expect(keys).toContain('members.invite');
      expect(response.body.data[0]).toHaveProperty('module');
    });
  });

  describe('invitations', () => {
    it('invites a person, who joins with exactly the invited role', async () => {
      const { browser, email } = await inviteAndAccept(t, owner, 'STAFF');
      expect(browser.context!.tenant!.id).toBe(owner.context!.tenant!.id);
      expect(browser.context!.roles.map((r) => r.key)).toEqual(['STAFF']);
      expect(browser.context!.permissions).toEqual([
        'ai.use',
        'bookings.create',
        'bookings.read',
        'branches.read',
        'catalog.read',
        'customers.manage',
        'customers.read',
        'inventory.read',
        'maintenance.read',
        'payments.read',
        'pricing.read',
        'rentals.process',
        'rentals.read',
        'tenant.read',
      ]);
      // The invitation link went to this address, so it counts as verified.
      expect(browser.context!.user.emailVerified).toBe(true);

      const invitations = (await owner.get('/invitations').expect(200)).body.data;
      expect(invitations.find((i: { email: string }) => i.email === email).status).toBe('ACCEPTED');
    });

    it('shows the invited person what they are accepting, without signing in', async () => {
      const email = uniqueEmail('preview');
      await owner.post('/invitations', { email, roleId: role('CASHIER').id });
      const token = t.mail.tokenFor(email, '/accept-invite')!;
      const preview = await new Browser(t).get(`/auth/invitations/${token}`).expect(200);
      expect(preview.body.data).toEqual({
        tenantName: 'Access Rules Rentals',
        email,
        roleName: 'Cashier',
        userExists: false,
      });
    });

    it('cannot be accepted twice', async () => {
      const email = uniqueEmail('twice');
      await owner.post('/invitations', { email, roleId: role('STAFF').id });
      const token = t.mail.tokenFor(email, '/accept-invite')!;
      const body = { token, firstName: 'A', lastName: 'B', password: PASSWORD };
      expect((await new Browser(t).post('/auth/invitations/accept', body)).status).toBe(200);
      const second = await new Browser(t).post('/auth/invitations/accept', body);
      expect(second.status).toBe(400);
      expect(second.body.error.code).toBe('TOKEN_INVALID');
    });

    it('stops working once revoked', async () => {
      const email = uniqueEmail('revoked');
      const created = await owner.post('/invitations', { email, roleId: role('STAFF').id });
      const token = t.mail.tokenFor(email, '/accept-invite')!;
      expect((await owner.delete(`/invitations/${created.body.data.id}`)).status).toBe(204);

      expect((await new Browser(t).get(`/auth/invitations/${token}`)).status).toBe(400);
      const accept = await new Browser(t).post('/auth/invitations/accept', {
        token,
        firstName: 'A',
        lastName: 'B',
        password: PASSWORD,
      });
      expect(accept.status).toBe(400);
    });

    it('stops working once expired', async () => {
      const email = uniqueEmail('expired');
      const created = await owner.post('/invitations', { email, roleId: role('STAFF').id });
      await t.platform.userInvitation.update({
        where: { id: created.body.data.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const token = t.mail.tokenFor(email, '/accept-invite')!;
      expect((await new Browser(t).get(`/auth/invitations/${token}`)).status).toBe(400);
    });

    it('refuses a second pending invitation and an existing member', async () => {
      const email = uniqueEmail('dupe');
      expect((await owner.post('/invitations', { email, roleId: role('STAFF').id })).status).toBe(
        201,
      );
      const again = await owner.post('/invitations', { email, roleId: role('STAFF').id });
      expect(again.status).toBe(409);
      const self = await owner.post('/invitations', {
        email: ownerEmail,
        roleId: role('STAFF').id,
      });
      expect(self.status).toBe(409);
    });

    it('applies the password policy to a new person', async () => {
      const email = uniqueEmail('weak');
      await owner.post('/invitations', { email, roleId: role('STAFF').id });
      const token = t.mail.tokenFor(email, '/accept-invite')!;
      const response = await new Browser(t).post('/auth/invitations/accept', {
        token,
        firstName: 'A',
        lastName: 'B',
        password: 'short1',
      });
      expect(response.status).toBe(422);
      expect(response.body.error.details[0].path).toBe('password');
    });

    it('requires the existing password when the email already has an account', async () => {
      const other = new Browser(t);
      const { email } = await other.register('Somewhere Else Rentals');
      await owner.post('/invitations', { email, roleId: role('STAFF').id });
      const token = t.mail.tokenFor(email, '/accept-invite')!;

      const preview = await new Browser(t).get(`/auth/invitations/${token}`).expect(200);
      expect(preview.body.data.userExists).toBe(true);

      const wrong = await new Browser(t).post('/auth/invitations/accept', {
        token,
        password: 'Not-Their-Password-1',
      });
      expect(wrong.status).toBe(401);
      expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');

      const browser = new Browser(t);
      const right = await browser.post('/auth/invitations/accept', { token, password: PASSWORD });
      expect(right.status).toBe(200);
      expect(right.body.data.tenant.id).toBe(owner.context!.tenant!.id);
      expect(right.body.data.memberships).toHaveLength(2);

      // Switching acts in the other business with that business's roles.
      const firstTenantId = other.context!.tenant!.id;
      const switched = await browser.post('/auth/switch-tenant', { tenantId: firstTenantId });
      expect(switched.status).toBe(200);
      expect(switched.body.data.tenant.id).toBe(firstTenantId);
      expect(switched.body.data.roles.map((r: { key: string }) => r.key)).toEqual(['TENANT_OWNER']);
      const list = await members(browser);
      expect(list.map((member) => member.email)).toEqual([email]);
    });
  });

  describe('permission checks', () => {
    it('denies a role without the permission, on reads and writes alike', async () => {
      const { browser: staff } = await inviteAndAccept(t, owner, 'STAFF');
      for (const path of ['/members', '/roles', '/permissions', '/invitations', '/audit-logs']) {
        const response = await staff.get(path);
        expect(response.status, path).toBe(403);
        expect(response.body.error.code).toBe('PERMISSION_DENIED');
      }
      const invite = await staff.post('/invitations', {
        email: uniqueEmail(),
        roleId: role('STAFF').id,
      });
      expect(invite.status).toBe(403);
      const create = await staff.post('/roles', { name: 'Sneaky', permissions: [] });
      expect(create.status).toBe(403);
    });

    it('applies a role change on the very next request', async () => {
      const { browser: staff, membershipId } = await inviteAndAccept(t, owner, 'STAFF');
      expect((await staff.get('/members')).status).toBe(403);
      await owner
        .put(`/members/${membershipId}/roles`, { roleIds: [role('BRANCH_MANAGER').id] })
        .expect(200);
      expect((await staff.get('/members')).status).toBe(200);
    });
  });

  describe('nobody can grant or act on more than they hold', () => {
    let admin: Browser;
    let adminMembershipId: string;

    beforeAll(async () => {
      ({ browser: admin, membershipId: adminMembershipId } = await inviteAndAccept(
        t,
        owner,
        'TENANT_ADMIN',
      ));
    });

    it('an admin cannot make themselves or anyone else an owner', async () => {
      const self = await admin.put(`/members/${adminMembershipId}/roles`, {
        roleIds: [role('TENANT_OWNER').id],
      });
      expect(self.status).toBe(403);
      expect(self.body.error.code).toBe('CANNOT_GRANT');

      const invite = await admin.post('/invitations', {
        email: uniqueEmail(),
        roleId: role('TENANT_OWNER').id,
      });
      expect(invite.status).toBe(403);
      expect(invite.body.error.code).toBe('CANNOT_GRANT');
    });

    it('an admin cannot demote, suspend, or remove an owner', async () => {
      const ownerMembership = (await members(admin)).find((m) => m.email === ownerEmail)!;
      const demote = await admin.put(`/members/${ownerMembership.id}/roles`, {
        roleIds: [role('STAFF').id],
      });
      const suspend = await admin.patch(`/members/${ownerMembership.id}/status`, {
        status: 'SUSPENDED',
      });
      const remove = await admin.delete(`/members/${ownerMembership.id}`);
      for (const response of [demote, suspend, remove]) {
        expect(response.status).toBe(403);
        expect(response.body.error.code).toBe('CANNOT_GRANT');
      }
    });

    it('no custom role may carry the owner-only permission', async () => {
      const response = await owner.post('/roles', {
        name: 'Shadow Owner',
        permissions: ['tenant.manage_owners'],
      });
      expect(response.status).toBe(422);
    });

    it('a role manager cannot put a permission they lack into a role', async () => {
      const created = await owner.post('/roles', {
        name: 'Role Keeper',
        description: 'Manages roles only',
        permissions: ['tenant.read', 'roles.read', 'roles.manage'],
      });
      expect(created.status).toBe(201);
      expect(created.body.data).toMatchObject({ key: 'CUSTOM_ROLE_KEEPER', isSystem: false });
      roles = (await owner.get('/roles').expect(200)).body.data;
      const { browser: keeper } = await inviteAndAccept(t, owner, 'CUSTOM_ROLE_KEEPER');

      const allowed = await keeper.post('/roles', {
        name: 'Readers',
        permissions: ['tenant.read', 'roles.read'],
      });
      expect(allowed.status).toBe(201);

      const escalate = await keeper.post('/roles', {
        name: 'Auditors',
        permissions: ['audit.read'],
      });
      expect(escalate.status).toBe(403);
      expect(escalate.body.error.code).toBe('CANNOT_GRANT');

      // Nor by editing their own role to add it.
      const selfEdit = await keeper.put(`/roles/${created.body.data.id}`, {
        name: 'Role Keeper',
        permissions: ['tenant.read', 'roles.read', 'roles.manage', 'members.update'],
      });
      expect(selfEdit.status).toBe(403);
    });
  });

  describe('the last owner', () => {
    it('cannot give up the owner role while they are the only owner', async () => {
      const self = (await members(owner)).find((m) => m.isSelf)!;
      const response = await owner.put(`/members/${self.id}/roles`, {
        roleIds: [role('TENANT_ADMIN').id],
      });
      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('LAST_OWNER');
    });

    it('cannot suspend or remove themselves', async () => {
      const self = (await members(owner)).find((m) => m.isSelf)!;
      expect(
        (await owner.patch(`/members/${self.id}/status`, { status: 'SUSPENDED' })).status,
      ).toBe(409);
      expect((await owner.delete(`/members/${self.id}`)).status).toBe(409);
    });

    it('two owners removing each other at the same moment leave one owner standing', async () => {
      const first = new Browser(t);
      await first.register('Two Owners Rentals');
      const tenantRoles: Role[] = (await first.get('/roles').expect(200)).body.data;
      const ownerRole = tenantRoles.find((r) => r.key === 'TENANT_OWNER')!;
      const email = uniqueEmail('co-owner');
      await first.post('/invitations', { email, roleId: ownerRole.id });
      const second = new Browser(t);
      await second.post('/auth/invitations/accept', {
        token: t.mail.tokenFor(email, '/accept-invite')!,
        firstName: 'Co',
        lastName: 'Owner',
        password: PASSWORD,
      });
      const list = await members(first);
      const firstId = list.find((m) => m.isSelf)!.id;
      const secondId = list.find((m) => !m.isSelf)!.id;

      const [a, b] = await Promise.all([
        first.delete(`/members/${secondId}`),
        second.delete(`/members/${firstId}`),
      ]);
      expect([a.status, b.status].filter((status) => status === 204)).toHaveLength(1);

      const owners = await t.platform.userRole.count({
        where: { tenantId: first.context!.tenant!.id, roleId: ownerRole.id },
      });
      expect(owners).toBe(1);
    });
  });

  describe('members', () => {
    it('a suspended member loses access at once and regains it when reactivated', async () => {
      const { browser: staff, membershipId } = await inviteAndAccept(t, owner, 'BRANCH_MANAGER');
      expect((await staff.get('/members')).status).toBe(200);

      await owner.patch(`/members/${membershipId}/status`, { status: 'SUSPENDED' }).expect(200);
      const me = await staff.me();
      expect(me.body.data.tenant).toBeNull();
      expect(me.body.data.permissions).toEqual([]);
      const denied = await staff.get('/members');
      expect(denied.status).toBe(403);
      expect(denied.body.error.code).toBe('NO_TENANT_CONTEXT');

      await owner.patch(`/members/${membershipId}/status`, { status: 'ACTIVE' }).expect(200);
      expect((await staff.get('/members')).status).toBe(200);
    });

    it('a suspended member cannot sign in to the business', async () => {
      const { email, membershipId } = await inviteAndAccept(t, owner, 'STAFF');
      await owner.patch(`/members/${membershipId}/status`, { status: 'SUSPENDED' }).expect(200);
      const response = await new Browser(t).login(email);
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('TENANT_UNAVAILABLE');
    });

    it('a removed member loses access at once', async () => {
      const { browser: staff, membershipId } = await inviteAndAccept(t, owner, 'BRANCH_MANAGER');
      expect((await owner.delete(`/members/${membershipId}`)).status).toBe(204);
      expect((await staff.get('/members')).status).toBe(403);
      expect((await members(owner)).some((m) => m.id === membershipId)).toBe(false);
    });

    it('rejects roles that do not exist', async () => {
      const { membershipId } = await inviteAndAccept(t, owner, 'STAFF');
      const response = await owner.put(`/members/${membershipId}/roles`, {
        roleIds: ['01900000-0000-7000-8000-000000000000'],
      });
      expect(response.status).toBe(422);
    });
  });

  describe('custom roles', () => {
    it('can be created, changed, and deleted', async () => {
      const created = await owner.post('/roles', {
        name: 'Front Desk',
        description: 'Greets customers',
        permissions: ['tenant.read'],
      });
      expect(created.status).toBe(201);
      const id = created.body.data.id as string;

      const updated = await owner
        .put(`/roles/${id}`, {
          name: 'Front Desk Lead',
          description: 'Leads the desk',
          permissions: ['tenant.read', 'members.read'],
        })
        .expect(200);
      expect(updated.body.data).toMatchObject({
        name: 'Front Desk Lead',
        permissions: ['members.read', 'tenant.read'],
      });

      expect((await owner.delete(`/roles/${id}`)).status).toBe(204);
      const after: Role[] = (await owner.get('/roles').expect(200)).body.data;
      expect(after.some((r) => r.id === id)).toBe(false);
    });

    it('refuses a duplicate name', async () => {
      await owner.post('/roles', { name: 'Night Shift', permissions: [] });
      const again = await owner.post('/roles', { name: 'night shift', permissions: [] });
      expect(again.status).toBe(409);
    });

    it('refuses to rename or delete a built-in role', async () => {
      const update = await owner.put(`/roles/${role('STAFF').id}`, {
        name: 'Staff',
        permissions: ['tenant.read', 'audit.read'],
      });
      expect(update.status).toBe(409);
      expect(update.body.error.code).toBe('SYSTEM_ROLE');
      const remove = await owner.delete(`/roles/${role('STAFF').id}`);
      expect(remove.body.error.code).toBe('SYSTEM_ROLE');
    });

    it('refuses to delete a role that is assigned', async () => {
      await owner.post('/roles', { name: 'In Use', permissions: ['tenant.read'] });
      roles = (await owner.get('/roles').expect(200)).body.data;
      await inviteAndAccept(t, owner, 'CUSTOM_IN_USE');
      const response = await owner.delete(`/roles/${role('CUSTOM_IN_USE').id}`);
      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('ROLE_IN_USE');
    });

    it('rejects an unknown permission', async () => {
      const response = await owner.post('/roles', {
        name: 'Imaginary',
        permissions: ['bookings.fly'],
      });
      expect(response.status).toBe(422);
    });
  });

  describe('built-in roles', () => {
    const permissionsOf = async (key: string): Promise<string[]> => {
      const all: Role[] = (await owner.get('/roles').expect(200)).body.data;
      return all.find((candidate) => candidate.key === key)!.permissions;
    };

    it('lets an owner change what one may do, at once, and put it back', async () => {
      const accountant = role('ACCOUNTANT');
      const before = await permissionsOf('ACCOUNTANT');
      expect(before).not.toContain('members.read');
      const { browser: member } = await inviteAndAccept(t, owner, 'ACCOUNTANT');
      expect((await member.get('/members')).status).toBe(403);

      const changed = await owner.put(`/roles/${accountant.id}/permissions`, {
        permissions: ['tenant.read', 'members.read'],
      });
      expect(changed.status, JSON.stringify(changed.body)).toBe(200);
      expect(changed.body.data).toMatchObject({
        key: 'ACCOUNTANT',
        name: accountant.name,
        isSystem: true,
        isCustomized: true,
        isEditable: true,
        permissions: ['members.read', 'tenant.read'],
      });
      // The person holding it is affected by their very next request.
      expect((await member.get('/members')).status).toBe(200);

      // The catalogue sync that runs on every deploy leaves a changed role alone.
      await syncAccessCatalogue(t.platform);
      expect(await permissionsOf('ACCOUNTANT')).toEqual(['members.read', 'tenant.read']);

      const reset = await owner.post(`/roles/${accountant.id}/reset`);
      expect(reset.status).toBe(200);
      expect(reset.body.data.isCustomized).toBe(false);
      expect(reset.body.data.permissions).toEqual(before);
      expect((await member.get('/members')).status).toBe(403);

      const actions = (await owner.get('/audit-logs?pageSize=50').expect(200)).body.data.map(
        (entry: { action: string }) => entry.action,
      );
      expect(actions).toEqual(
        expect.arrayContaining(['role.permissions_changed', 'role.permissions_reset']),
      );
      // The catalogue sync visits every business in the test database.
    }, 120_000);

    it('keeps Owner, Administrator and Customer as they are', async () => {
      for (const key of ['TENANT_OWNER', 'TENANT_ADMIN', 'CUSTOMER']) {
        expect(role(key)).toMatchObject({ isEditable: false, isCustomized: false });
        const change = await owner.put(`/roles/${role(key).id}/permissions`, {
          permissions: ['tenant.read'],
        });
        expect([change.status, change.body.error.code], key).toEqual([409, 'SYSTEM_ROLE']);
        const reset = await owner.post(`/roles/${role(key).id}/reset`);
        expect([reset.status, reset.body.error.code], key).toEqual([409, 'SYSTEM_ROLE']);
      }
    });

    it('never puts managing owners into another role', async () => {
      const change = await owner.put(`/roles/${role('STAFF').id}/permissions`, {
        permissions: ['tenant.read', 'tenant.manage_owners'],
      });
      expect(change.status).toBe(422);
      expect(await permissionsOf('STAFF')).not.toContain('tenant.manage_owners');
    });

    it('needs roles.manage, and hands out only what the person holds', async () => {
      const { browser: staff } = await inviteAndAccept(t, owner, 'STAFF');
      const denied = await staff.put(`/roles/${role('CASHIER').id}/permissions`, {
        permissions: ['tenant.read'],
      });
      expect([denied.status, denied.body.error.code]).toEqual([403, 'PERMISSION_DENIED']);
      expect((await staff.post(`/roles/${role('CASHIER').id}/reset`)).status).toBe(403);

      // A manager given roles.manage still cannot grant what they do not have.
      const manager = role('BRANCH_MANAGER');
      const managerBefore = await permissionsOf('BRANCH_MANAGER');
      await owner
        .put(`/roles/${manager.id}/permissions`, {
          permissions: [...managerBefore, 'roles.manage'],
        })
        .expect(200);
      const { browser: branchManager } = await inviteAndAccept(t, owner, 'BRANCH_MANAGER');
      const cashierBefore = await permissionsOf('CASHIER');
      const beyond = await branchManager.put(`/roles/${role('CASHIER').id}/permissions`, {
        permissions: [...cashierBefore, 'billing.manage'],
      });
      expect([beyond.status, beyond.body.error.code]).toEqual([403, 'CANNOT_GRANT']);
      expect(await permissionsOf('CASHIER')).toEqual(cashierBefore);
      const within = await branchManager.put(`/roles/${role('CASHIER').id}/permissions`, {
        permissions: [...cashierBefore, 'customers.manage'],
      });
      expect(within.status, JSON.stringify(within.body)).toBe(200);

      expect((await owner.post(`/roles/${role('CASHIER').id}/reset`)).status).toBe(200);
      expect((await owner.post(`/roles/${manager.id}/reset`)).status).toBe(200);
      expect(await permissionsOf('BRANCH_MANAGER')).toEqual(managerBefore);
    });

    it('edits a custom role as a whole, not through the built-in route', async () => {
      const made = await owner.post('/roles', { name: 'Weekend Crew', permissions: [] });
      const change = await owner.put(`/roles/${made.body.data.id}/permissions`, {
        permissions: ['tenant.read'],
      });
      expect(change.status).toBe(409);
    });
  });

  describe('audit log', () => {
    it('records who did what, newest first, with pagination', async () => {
      const response = await owner.get('/audit-logs?pageSize=5').expect(200);
      expect(response.body.data).toHaveLength(5);
      expect(response.body.meta.pagination).toMatchObject({ page: 1, pageSize: 5 });
      expect(response.body.meta.pagination.total).toBeGreaterThan(5);
      const times = response.body.data.map((entry: { createdAt: string }) => entry.createdAt);
      expect([...times].sort().reverse()).toEqual(times);

      const all = await owner.get('/audit-logs?pageSize=100').expect(200);
      const actions = new Set(all.body.data.map((entry: { action: string }) => entry.action));
      for (const action of [
        'tenant.registered',
        'invitation.created',
        'invitation.accepted',
        'member.roles_changed',
        'member.suspended',
        'member.removed',
        'role.created',
        'role.updated',
        'role.deleted',
      ]) {
        expect(actions, action).toContain(action);
      }
      const created = all.body.data.find(
        (entry: { action: string }) => entry.action === 'role.created',
      );
      expect(created.actor.email).toBe(ownerEmail);
    });

    it('filters by action', async () => {
      const response = await owner.get('/audit-logs?action=role.').expect(200);
      expect(response.body.data.length).toBeGreaterThan(0);
      expect(
        response.body.data.every((entry: { action: string }) => entry.action.startsWith('role.')),
      ).toBe(true);
    });

    it('cannot be altered, even by the platform connection', async () => {
      const entry = await t.platform.auditLog.findFirstOrThrow({
        where: { tenantId: owner.context!.tenant!.id },
      });
      await expect(
        t.platform.auditLog.update({ where: { id: entry.id }, data: { action: 'tampered' } }),
      ).rejects.toThrow();
      await expect(t.platform.auditLog.delete({ where: { id: entry.id } })).rejects.toThrow();
    });
  });
});
