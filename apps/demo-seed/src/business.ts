import type { BranchInfo } from '@rentflow/types';
import type { Team } from './accounts.js';
import { DEMO_TIMEZONE, type Clock } from './clock.js';
import {
  BRANCHES,
  BUSINESS_PROFILE,
  CONTRACT_TEMPLATE,
  STOREFRONT,
  type BranchKey,
} from './content.js';
import { SeedError, say, step } from './log.js';

/** Fixed-date Philippine holidays, as month-day. The next few that fall after today are added. */
const HOLIDAYS: readonly { day: string; name: string }[] = [
  { day: '01-01', name: "New Year's Day" },
  { day: '04-09', name: 'Araw ng Kagitingan' },
  { day: '05-01', name: 'Labor Day' },
  { day: '06-12', name: 'Independence Day' },
  { day: '11-01', name: "All Saints' Day" },
  { day: '11-30', name: 'Bonifacio Day' },
  { day: '12-25', name: 'Christmas Day' },
  { day: '12-30', name: 'Rizal Day' },
];

/** The dates of the holidays the demo adds: the next three after today. */
export function upcomingHolidays(clock: Clock): { date: string; name: string }[] {
  const year = Number(clock.today.slice(0, 4));
  return [year, year + 1]
    .flatMap((each) =>
      HOLIDAYS.map((holiday) => ({ date: `${each}-${holiday.day}`, name: holiday.name })),
    )
    .filter((holiday) => holiday.date > clock.today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 3);
}

/** Profile, opening hours, tax, policies, the two branches, holidays, the agreement wording. */
export async function setUpBusiness(
  team: Team,
  clock: Clock,
): Promise<Record<BranchKey, BranchInfo>> {
  const { api } = team.owner;

  const profile = await api.business.get();
  const weekday = { open: '08:00', close: '20:00' };
  await step('Saving the business profile', () =>
    api.business.update({
      ...profile,
      ...BUSINESS_PROFILE,
      currency: 'PHP',
      timezone: DEMO_TIMEZONE,
      contactEmail: `hello@${team.mailDomain}`,
      businessHours: {
        mon: weekday,
        tue: weekday,
        wed: weekday,
        thu: weekday,
        fri: weekday,
        sat: weekday,
        sun: { open: '09:00', close: '18:00' },
      },
      // The deposit must be in before anything is handed over.
      handoverPayment: 'DEPOSIT',
    }),
  );

  const [first] = await api.branches.list();
  if (!first) throw new SeedError('The new business has no branch.');
  const branchBody = (key: BranchKey) => ({
    ...BRANCHES[key],
    email: `${key === 'main' ? 'qc' : 'makati'}@${team.mailDomain}`,
    province: 'Metro Manila',
    timezone: null,
  });
  const main = await step('Naming the main branch', () =>
    api.branches.update(first.id, branchBody('main')),
  );
  const second = await step('Opening the second branch', () =>
    api.branches.create(branchBody('second')),
  );

  for (const holiday of upcomingHolidays(clock)) {
    await step(`Adding the holiday ${holiday.name}`, () =>
      api.business.holidays.create({ date: holiday.date, name: holiday.name, branchId: null }),
    );
  }
  await step('Saving the rental agreement wording', () =>
    api.contracts.templates.save(CONTRACT_TEMPLATE),
  );
  say('  Profile, opening hours, 12% VAT, policies, two branches, three holidays.');
  return { main, second };
}

/** Switches the public site on, with online booking. */
export async function publishStorefront(team: Team): Promise<void> {
  await step('Publishing the public site', () =>
    team.owner.api.storefront.updateSettings({
      enabled: true,
      onlineBookingEnabled: true,
      // An online request keeps its units for three days while staff decide.
      onlineHoldMinutes: 4320,
      ...STOREFRONT,
    }),
  );
  say(`  Public site published at /${team.slug}, with online booking.`);
}
