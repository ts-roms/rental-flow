import { writeFile } from 'node:fs/promises';
import { passwordContainsEmailName } from '@rentflow/validation';
import {
  DEMO_BUSINESS_NAME,
  loginsFileFor,
  mailDomainFor,
  slugOf,
  type SeedConfig,
} from './config.js';
import { OWNER, PORTAL_CUSTOMER, STAFF, type StaffKey, type StaffMember } from './content.js';
import { createSession, type Session } from './http.js';
import { SeedError, say, step } from './log.js';
import type { Platform } from './platform.js';

export interface Team {
  tenantId: string;
  slug: string;
  businessName: string;
  mailDomain: string;
  owner: Session;
  staff: Record<StaffKey, Session>;
  /** A session nobody is signed in to yet, for a customer or any other visitor. */
  visitor(label: string): Session;
}

const address = (mailbox: string, domain: string): string => `${mailbox}@${domain}`;

/**
 * Chooses the business name and stops when the demo is already there. Nothing
 * has been created when this returns or throws.
 */
export async function chooseBusiness(
  config: SeedConfig,
  platform: Platform,
): Promise<{ businessName: string; slug: string; mailDomain: string }> {
  let businessName = config.requestedName ?? DEMO_BUSINESS_NAME;
  if (await platform.slugExists(slugOf(businessName))) {
    if (!config.copy) {
      throw new SeedError(
        config.requestedName
          ? `A business at "${slugOf(businessName)}" already exists. Nothing was changed. Choose another --name.`
          : `The demo business "${slugOf(businessName)}" already exists. Nothing was changed.\n` +
              'Its records include payments and ledger entries, which are never deleted, so it is not reset.\n' +
              'To seed another copy next to it, run: pnpm demo:seed --copy',
      );
    }
    let number = 2;
    while (await platform.slugExists(slugOf(`${DEMO_BUSINESS_NAME} ${number}`))) number += 1;
    businessName = `${DEMO_BUSINESS_NAME} ${number}`;
  }
  const slug = slugOf(businessName);
  const mailDomain = mailDomainFor(slug);

  const emails = [OWNER, ...STAFF, PORTAL_CUSTOMER].map((person) =>
    address(person.mailbox, mailDomain),
  );
  const taken = await platform.takenEmails(emails);
  if (taken.length > 0) {
    throw new SeedError(
      `These demo sign-ins already exist, from an earlier run: ${taken.join(', ')}. Nothing was changed. Use --name with a name that has not been used.`,
    );
  }
  const clash = emails.find((email) => passwordContainsEmailName(config.password, email));
  if (clash) {
    throw new SeedError(
      `DEMO_SEED_PASSWORD must not contain the name part of a demo address (${clash.split('@')[0]}).`,
    );
  }
  return { businessName, slug, mailDomain };
}

interface MailpitSearch {
  messages: { ID: string }[];
}

/**
 * The token in the newest link sent to `to` whose path is `path`. The worker
 * delivers mail to Mailpit, where a person would open it; this reads the same
 * message (see apps/e2e/support/mail.ts).
 */
async function emailedToken(
  config: SeedConfig,
  to: string,
  path: string,
  timeoutMs = 60_000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const search = await fetch(
      `${config.mailOrigin}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}&limit=10`,
    ).catch(() => undefined);
    if (search?.ok) {
      const { messages } = (await search.json()) as MailpitSearch;
      for (const summary of messages) {
        const message = (await (
          await fetch(`${config.mailOrigin}/api/v1/message/${summary.ID}`)
        ).json()) as { Text: string };
        for (const word of message.Text.split(/\s+/)) {
          if (!URL.canParse(word)) continue;
          const url = new URL(word);
          const token = url.searchParams.get('token');
          if (url.pathname === path && token) return token;
        }
      }
    }
    if (Date.now() > deadline) {
      throw new SeedError(
        `No invitation email for ${to} reached Mailpit at ${config.mailOrigin} within a minute. ` +
          'Invitations are sent by the worker: check that it and Mailpit are running, then seed under a new --name.',
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

/**
 * Registers the business as its owner would, puts it on the Professional plan,
 * and brings in the team through real invitations.
 */
export async function createTeam(
  config: SeedConfig,
  platform: Platform,
  business: { businessName: string; slug: string; mailDomain: string },
): Promise<Team> {
  const onRateLimited = () => platform.clearRateLimits();
  const session = (label: string) => createSession(label, config.apiOrigin, onRateLimited);
  const { mailDomain } = business;

  const owner = session('owner');
  const ownerEmail = address(OWNER.mailbox, mailDomain);
  owner.context = await step('Registering the business', () =>
    owner.api.auth.register({
      businessName: business.businessName,
      firstName: OWNER.firstName,
      lastName: OWNER.lastName,
      email: ownerEmail,
      password: config.password,
    }),
  );
  const membership = owner.context.memberships[0];
  const tenantId = owner.context.tenant?.id ?? membership?.tenantId;
  if (!tenantId) throw new SeedError('Registration returned no business.');

  const seen = await platform.tenant(tenantId);
  if (!seen) {
    throw new SeedError(
      'The business was registered through the API but is not in the database in .env. ' +
        'The API and DATABASE_PLATFORM_URL belong to different stacks; nothing more was done.',
    );
  }
  if (seen.status === 'PENDING') {
    // This platform approves new businesses by hand; the demo is approved as
    // an administrator would from /admin.
    await platform.approve(tenantId);
  }
  await platform.markEmailVerified(ownerEmail);
  // The public site is an Enterprise feature, and the demo shows it.
  await platform.usePlan(tenantId, 'ENTERPRISE');
  owner.context = await owner.api.auth.me();
  if (!owner.context.tenant) throw new SeedError('The owner has no business after registering.');
  const slug = owner.context.tenant.slug;
  say(`  Business "${business.businessName}" registered at /${slug}, on the Professional plan.`);

  const roles = await owner.api.roles.list();
  const staff = {} as Record<StaffKey, Session>;
  for (const member of STAFF) {
    const role = roles.find((candidate) => candidate.key === member.role);
    if (!role)
      throw new SeedError(`This stack has no ${member.role} role. Run pnpm db:seed first.`);
    const email = address(member.mailbox, mailDomain);
    await step(`Inviting ${member.firstName} ${member.lastName}`, () =>
      owner.api.invitations.create({ email, roleId: role.id }),
    );
    const token = await emailedToken(config, email, '/accept-invite');
    const invited = session(member.key);
    invited.context = await step(`Accepting the invitation of ${member.firstName}`, () =>
      invited.api.auth.acceptInvitation({
        token,
        firstName: member.firstName,
        lastName: member.lastName,
        password: config.password,
      }),
    );
    staff[member.key] = invited;
  }
  say(`  ${STAFF.length} team members invited by email and joined.`);

  return {
    tenantId,
    slug,
    businessName: business.businessName,
    mailDomain,
    owner,
    staff,
    visitor: session,
  };
}

/** Limits each branch manager to their branch, then refreshes what every session may do. */
export async function restrictToBranches(
  team: Team,
  branchIds: Record<NonNullable<StaffMember['branch']>, string>,
): Promise<void> {
  const members = await team.owner.api.members.list();
  for (const member of STAFF) {
    if (!member.branch) continue;
    const email = address(member.mailbox, team.mailDomain);
    const row = members.find((candidate) => candidate.email === email);
    if (!row) throw new SeedError(`${email} is not a member of the business.`);
    await step(`Assigning ${member.firstName} to a branch`, () =>
      team.owner.api.members.updateBranches(row.id, { branchIds: [branchIds[member.branch!]] }),
    );
  }
  for (const session of Object.values(team.staff)) {
    session.context = await session.api.auth.me();
  }
}

const ROLE_NAMES: Record<StaffMember['role'], string> = {
  TENANT_OWNER: 'Owner',
  TENANT_ADMIN: 'Administrator',
  BRANCH_MANAGER: 'Branch manager',
  RENTAL_MANAGER: 'Rental manager',
  INVENTORY_MANAGER: 'Inventory manager',
  CASHIER: 'Cashier',
  STAFF: 'Staff',
  ACCOUNTANT: 'Accountant',
  CUSTOMER: 'Customer',
};

/**
 * Writes the demo sign-ins to a git-ignored file at the repository root and
 * returns its path. This file is the only place the password is written.
 */
export async function writeLoginsFile(config: SeedConfig, team: Team): Promise<string> {
  const file = loginsFileFor(config, team.slug);
  const row = (who: string, role: string, mailbox: string) =>
    `  ${role.padEnd(34)} ${address(mailbox, team.mailDomain).padEnd(44)} ${who}`;
  const lines = [
    `RentFlow demo sign-ins: ${team.businessName}`,
    `Written by pnpm demo:seed on ${new Date().toISOString()}. Development only. Do not commit.`,
    '',
    `Staff sign-in     ${config.webOrigin}/login`,
    `Public site       ${config.webOrigin}/${team.slug}`,
    `Customer sign-in  ${config.webOrigin}/${team.slug}/login`,
    '',
    `Password (the same for every account below): ${config.password}`,
    '',
    'Staff',
    row(`${OWNER.firstName} ${OWNER.lastName}`, 'Owner', OWNER.mailbox),
    ...STAFF.map((member) =>
      row(
        `${member.firstName} ${member.lastName}`,
        `${ROLE_NAMES[member.role]}${member.branch ? ` (${member.branch === 'main' ? 'Quezon City' : 'Makati'} only)` : ''}`,
        member.mailbox,
      ),
    ),
    '',
    'Customer (public site and customer portal)',
    row(
      `${PORTAL_CUSTOMER.firstName} ${PORTAL_CUSTOMER.lastName}`,
      'Customer',
      PORTAL_CUSTOMER.mailbox,
    ),
    '',
    'Mail to these addresses is delivered to Mailpit only.',
    '',
  ];
  await writeFile(file, lines.join('\n'), { encoding: 'utf8', mode: 0o600 });
  return file;
}
