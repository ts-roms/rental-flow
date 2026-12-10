/**
 * pnpm demo:seed
 *
 * Fills the local development stack with one demo rental business by using the
 * product the way its people would: through the HTTP API. See config.ts for
 * the flags and the safety rules, and docs/deployment/local-development.md.
 */
import { chooseBusiness, createTeam, restrictToBranches, writeLoginsFile } from './accounts.js';
import { publishStorefront, setUpBusiness } from './business.js';
import { setUpCatalogue } from './catalogue.js';
import { createClock } from './clock.js';
import { resolveConfig } from './config.js';
import { CUSTOMERS } from './content.js';
import { blockCustomer, setUpCustomers } from './customers.js';
import { runBookings, type World } from './lifecycle.js';
import { SeedError, allNotes, describeError, say, warn } from './log.js';
import { runMaintenance } from './maintenance.js';
import { buildPlan } from './plan.js';
import { Platform } from './platform.js';
import { runPortal } from './portal.js';
import { useAssistant, verify } from './verify.js';

async function apiIsUp(apiOrigin: string): Promise<boolean> {
  try {
    const response = await fetch(`${apiOrigin}/health/ready`, {
      signal: AbortSignal.timeout(5000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function main(): Promise<number> {
  const config = resolveConfig(process.argv.slice(2));
  if (!config) return 0;

  if (!(await apiIsUp(config.apiOrigin))) {
    throw new SeedError(
      `The API at ${config.apiOrigin} is not answering. Start the development stack (pnpm dev) and try again. Nothing was changed.`,
    );
  }

  const platform = new Platform(config.platformDatabaseUrl, config.redisUrl);
  try {
    const business = await chooseBusiness(config, platform);
    const clock = createClock();
    // The plan is worked out before anything is created, so a plan that cannot be met changes nothing.
    const plan = buildPlan(clock);
    say(`Seeding "${business.businessName}" through ${config.apiOrigin}`);
    await platform.clearRateLimits();

    say('Team');
    const team = await createTeam(config, platform, business);
    const loginsFile = await writeLoginsFile(config, team);

    say('Business');
    const branches = await setUpBusiness(team, clock);
    await restrictToBranches(team, { main: branches.main.id, second: branches.second.id });

    say('Catalogue');
    const catalogue = await setUpCatalogue(team, branches, clock);
    await publishStorefront(team);

    say('Customers');
    const customers = await setUpCustomers(team, platform, clock, config.password);

    const world: World = { config, platform, team, catalogue, customers, clock };
    say('Bookings and rentals');
    const { bookings, failed } = await runBookings(world, plan);
    const blocked = customers.list.find((_, index) => CUSTOMERS[index]?.blocked);
    if (blocked) await blockCustomer(team, blocked);

    say('Public site and customer account');
    await runPortal(world, plan.online, bookings);

    say('Maintenance');
    await runMaintenance(world, plan, bookings);

    say('Assistant');
    await useAssistant(world);

    say('Checking the result through the API');
    const { problems } = await verify(world);

    const notes = allNotes();
    if (notes.length > 0) {
      say('');
      say('Notes');
      for (const line of notes) say(`  - ${line}`);
    }
    say('');
    say(
      config.historicPayments
        ? 'Dates: bookings, rentals, returns and payments carry their dates in the past. Ledger entries, deposit movements and refunds are append-only and are dated now.'
        : 'Dates: bookings, rentals and returns carry their dates in the past. Payments, refunds, deposit movements and ledger entries are all dated now, so the money reports agree with each other.',
    );
    say(`Public site: ${config.webOrigin}/${team.slug}`);
    say(`Sign-ins (owner, staff, one customer) are in: ${loginsFile}`);
    if (problems.length > 0) {
      warn('');
      warn('The demo was created, but these checks failed:');
      for (const problem of problems) warn(`  - ${problem}`);
      return 1;
    }
    if (failed > 0) {
      warn(`The demo was created, but ${failed} step(s) failed; see the notes above.`);
      return 1;
    }
    say('Done. Every check passed.');
    return 0;
  } finally {
    await platform.close();
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    warn(error instanceof SeedError ? error.message : `demo:seed failed: ${describeError(error)}`);
    if (!(error instanceof SeedError) && error instanceof Error && error.stack) warn(error.stack);
    process.exitCode = 1;
  },
);
