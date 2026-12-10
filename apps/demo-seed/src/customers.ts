import type { CustomerBody } from '@rentflow/validation';
import type { Team } from './accounts.js';
import { DAY_MS, type Clock } from './clock.js';
import { CUSTOMERS, PORTAL_CUSTOMER, type CustomerSpec } from './content.js';
import { SeedError, say, step } from './log.js';
import type { Platform } from './platform.js';
import type { Session } from './http.js';

export interface SeededCustomer {
  id: string;
  displayName: string;
  spec: CustomerSpec;
  /** When the business first met them. They cannot have bookings from before that. */
  since: Date;
  body: CustomerBody;
}

export interface Customers {
  /** In the order of `CUSTOMERS`. */
  list: SeededCustomer[];
  /** The customer who signed up on the public site. */
  portal: SeededCustomer;
  portalSession: Session;
}

const PORTAL_SINCE_DAYS = 45;

/**
 * Customers as the front desk enters them, and one who signs up on the public
 * site. Each record is then dated to when the business would have met them,
 * so "new customers" in the reports are spread over the quarter.
 */
export async function setUpCustomers(
  team: Team,
  platform: Platform,
  clock: Clock,
  password: string,
): Promise<Customers> {
  const desks = [team.staff.frontDesk, team.staff.managerMain, team.staff.managerSecond];
  const list: SeededCustomer[] = [];
  for (const [index, spec] of CUSTOMERS.entries()) {
    const desk = desks[index % desks.length]!;
    const body: CustomerBody = {
      type: spec.companyName ? 'COMPANY' : 'INDIVIDUAL',
      firstName: spec.firstName,
      lastName: spec.lastName ?? '',
      companyName: spec.companyName ?? '',
      email: spec.mailbox ? `${spec.mailbox}@${team.mailDomain}` : null,
      phone: spec.phone,
      groupTag: spec.groupTag ?? null,
      notes: spec.notes ?? '',
    };
    const created = await step(`Adding the customer ${spec.firstName}`, () =>
      desk.api.customers.create(body),
    );
    const since = new Date(clock.now.getTime() - spec.sinceDays * DAY_MS);
    await platform.dateCustomer(team.tenantId, created.id, since);
    list.push({ id: created.id, displayName: created.displayName, spec, since, body });
  }

  // One customer signs up on the public site, as a visitor would.
  const portalSession = team.visitor('customer');
  const email = `${PORTAL_CUSTOMER.mailbox}@${team.mailDomain}`;
  portalSession.context = await step('Signing up a customer on the public site', () =>
    portalSession.api.store(team.slug).register({
      firstName: PORTAL_CUSTOMER.firstName,
      lastName: PORTAL_CUSTOMER.lastName,
      email,
      phone: PORTAL_CUSTOMER.phone,
      password,
      acceptTerms: true,
    }),
  );
  // Stands in for opening the verification email.
  await platform.markEmailVerified(email);
  // Registering answers with the session; reading it back gives the SDK its CSRF token.
  portalSession.context = await portalSession.api.auth.me();
  const account = await portalSession.api.portal(team.slug).session();
  if (!account.customer) throw new SeedError('The online customer has no customer record.');
  await step('Saving the online customer’s address', () =>
    portalSession.api.portal(team.slug).addresses.add({
      label: 'Home',
      addressLine: '88 Mabini Street, Barangay Demo',
      city: 'Quezon City',
      province: 'Metro Manila',
      postalCode: '1100',
      isDefault: true,
    }),
  );
  const record = await team.owner.api.customers.get(account.customer.id);
  const since = new Date(clock.now.getTime() - PORTAL_SINCE_DAYS * DAY_MS);
  await platform.dateCustomer(team.tenantId, record.id, since);

  say(`  ${list.length} customers entered by staff, 1 signed up on the public site.`);
  return {
    list,
    portal: {
      id: record.id,
      displayName: record.displayName,
      spec: { ...PORTAL_CUSTOMER, sinceDays: PORTAL_SINCE_DAYS },
      since,
      body: {
        firstName: PORTAL_CUSTOMER.firstName,
        lastName: PORTAL_CUSTOMER.lastName,
        phone: PORTAL_CUSTOMER.phone,
      },
    },
    portalSession,
  };
}

/** Blocks a customer after their history has been written, as staff would after a bad rental. */
export async function blockCustomer(team: Team, customer: SeededCustomer): Promise<void> {
  await step(`Blocking ${customer.displayName}`, () =>
    team.owner.api.customers.update(customer.id, { ...customer.body, status: 'BLOCKED' }),
  );
}
