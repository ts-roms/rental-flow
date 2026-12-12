import {
  AI_INTENTS,
  AI_INTENT_PERMISSIONS,
  type AiFact,
  type AiIntent,
  type AiLink,
  type DashboardMetrics,
  type PermissionKey,
} from '@rentflow/types';
import type { AiContext } from '../application/context-retrieval.service.js';
import type { Grounding } from './confidence-scorer.js';
import { changePercent, pricingFindings } from './rule-engine.js';

export interface Draft {
  text: string;
  facts: AiFact[];
  links: AiLink[];
  suggestions: string[];
  grounding: Grounding;
}

export interface Reader {
  timezone: string;
  currency: string;
  can: (permission: PermissionKey) => boolean;
}

/** A question to try, and the permission its answer needs. */
export const EXAMPLES: { text: string; needs: PermissionKey | null }[] = [
  { text: 'Give me a summary of today', needs: null },
  { text: 'Which rentals are overdue?', needs: 'rentals.read' },
  { text: 'How much revenue did we make this month?', needs: 'finance.read' },
  { text: 'Which products are underused?', needs: 'inventory.read' },
  { text: 'What is in demand this month?', needs: 'bookings.read' },
  { text: 'Should we change any prices?', needs: 'pricing.read' },
  { text: 'What maintenance is open?', needs: 'maintenance.read' },
  { text: 'How many assets are damaged?', needs: 'inventory.read' },
  { text: 'What are our opening hours?', needs: 'settings.read' },
  { text: 'How do I check out a rental?', needs: null },
];

/** Questions this person can usefully ask. */
export function examplesFor(can: Reader['can'], limit = 6): string[] {
  return EXAMPLES.filter((example) => example.needs === null || can(example.needs))
    .map((example) => example.text)
    .slice(0, limit);
}

const LINKS: Record<string, { label: string; href: string; needs: PermissionKey }> = {
  bookings: { label: 'Bookings', href: '/app/bookings', needs: 'bookings.read' },
  calendar: { label: 'Booking calendar', href: '/app/calendar', needs: 'bookings.read' },
  rentals: { label: 'Rentals', href: '/app/rentals', needs: 'rentals.read' },
  finance: { label: 'Finance', href: '/app/finance', needs: 'finance.read' },
  reports: { label: 'Reports', href: '/app/reports', needs: 'reports.read' },
  pricing: { label: 'Pricing', href: '/app/pricing', needs: 'pricing.read' },
  products: { label: 'Products', href: '/app/products', needs: 'catalog.read' },
  assets: { label: 'Assets', href: '/app/assets', needs: 'inventory.read' },
  maintenance: { label: 'Maintenance', href: '/app/maintenance', needs: 'maintenance.read' },
  settings: { label: 'Business settings', href: '/app/settings', needs: 'settings.read' },
  customers: { label: 'Customers', href: '/app/customers', needs: 'customers.read' },
  payments: { label: 'Payments', href: '/app/payments', needs: 'payments.read' },
  refunds: { label: 'Refunds', href: '/app/refunds', needs: 'payments.read' },
  team: { label: 'Team', href: '/app/team', needs: 'members.read' },
  rules: { label: 'Rental rules', href: '/app/rental-rules', needs: 'pricing.read' },
  resources: { label: 'Resources', href: '/app/resources', needs: 'inventory.read' },
};

const HOW_TO: Record<string, { steps: string[]; links: string[] }> = {
  booking: {
    steps: [
      'Open Bookings and choose New booking.',
      'Pick the customer, the branch, and the dates and times.',
      'Add each product. Availability and the price are checked as you add them.',
      'Save. The booking is pending until it is confirmed.',
    ],
    links: ['bookings', 'calendar'],
  },
  check_out: {
    steps: [
      'Open the confirmed booking and choose Check out.',
      'Confirm the customer, the payment and the deposit.',
      'Record the condition of each unit, and mileage or fuel where they apply.',
      'Have the customer acknowledge the agreement, then complete the check-out.',
    ],
    links: ['bookings', 'rentals'],
  },
  check_in: {
    steps: [
      'Open Rentals and pick the rental being returned.',
      'Record the return time and the condition of each unit.',
      'Add damage or missing-item charges if there are any. Late fees are worked out for you.',
      'Settle what is owed, decide the deposit, and complete the return.',
    ],
    links: ['rentals'],
  },
  payment: {
    steps: [
      'Open the booking and choose Record payment.',
      'Enter the amount and how it was paid.',
      'Save. A receipt is created and the balance is updated.',
    ],
    links: ['bookings', 'payments'],
  },
  refund: {
    steps: [
      'Open the booking and go to its payments and deposit.',
      'Choose Refund for a payment, or Refund deposit for a deposit that is held.',
      'Enter the amount and the reason, then confirm. The ledger is updated.',
    ],
    links: ['refunds', 'payments'],
  },
  customer: {
    steps: [
      'Open Customers and choose New customer.',
      'Enter the name and contact details, then save.',
      'Their bookings, payments and documents appear on their page from then on.',
    ],
    links: ['customers'],
  },
  maintenance: {
    steps: [
      'Open Maintenance and choose New work order.',
      'Pick the asset or resource, the type of work and the planned dates.',
      'Tick "out of service" if the unit must not be booked meanwhile.',
      'Start the work when it begins, add costs, and complete it when done.',
    ],
    links: ['maintenance'],
  },
  block: {
    steps: [
      'To close the whole business for a day, add it under Rental rules as a closed date.',
      'To take one resource out for a time, open Resources, pick it, and add a block.',
      'Existing bookings are not cancelled by a block: check the calendar first.',
    ],
    links: ['rules', 'resources', 'calendar'],
  },
  pricing: {
    steps: [
      'Open Pricing and pick the product.',
      'Set its rates per hour, day, week or month.',
      'Add rules for peak times, weekends, holidays or long rentals, and discount codes.',
      'New prices apply to new bookings. Confirmed bookings keep the price they were quoted.',
    ],
    links: ['pricing'],
  },
  team: {
    steps: [
      'Open Team and choose Invite.',
      'Enter the email address, pick a role, and limit them to branches if needed.',
      'They get an invitation to set their own password.',
    ],
    links: ['team'],
  },
  asset: {
    steps: [
      'Create the product first, under Products, and choose how it is stocked.',
      'For individual units, add each one under Assets with its tag or serial number.',
      'For counted stock, set the quantity under Inventory. For courts and rooms, add them under Resources.',
    ],
    links: ['products', 'assets', 'resources'],
  },
};

const DAY_NAMES: [string, string][] = [
  ['mon', 'Monday'],
  ['tue', 'Tuesday'],
  ['wed', 'Wednesday'],
  ['thu', 'Thursday'],
  ['fri', 'Friday'],
  ['sat', 'Saturday'],
  ['sun', 'Sunday'],
];

const STATUS_WORDS: Record<string, string> = {
  PENDING: 'waiting to be confirmed',
  CONFIRMED: 'confirmed',
  CHECKED_OUT: 'out with the customer',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
  REJECTED: 'rejected',
  EXPIRED: 'expired before it was confirmed',
  NO_SHOW: 'marked as a no-show',
};

/** "PHP 12,345.00". */
export function cash(currency: string, amount: string): string {
  const [whole = '0', cents = '00'] = amount.split('.');
  const sign = whole.startsWith('-') ? '-' : '';
  const digits = whole.replace('-', '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${currency} ${digits}.${cents}`;
}

const plural = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;

const when = (instant: Date | string, timezone: string): string =>
  new Intl.DateTimeFormat('en-PH', {
    timeZone: timezone,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(instant));

const lateBy = (hours: number): string =>
  hours < 1
    ? 'under an hour'
    : hours < 48
      ? plural(hours, 'hour')
      : plural(Math.floor(hours / 24), 'day');

/**
 * Writes an answer from the records that were fetched. Every number in the
 * text and the facts comes from `context`; where the records hold nothing the
 * answer says so instead of filling the gap.
 */
/**
 * The day in the order it needs doing, in sentences that read well aloud:
 * what is late first, then what is due, then what is coming and what is owed.
 * Only what the person may see is mentioned, and nothing is invented.
 */
export function briefText(
  d: DashboardMetrics,
  part: 'morning' | 'afternoon' | 'evening',
  money: (amount: string) => string,
): string {
  const verb = (n: number, one: string, many: string) => (n === 1 ? one : many);
  const lines = [`Good ${part}. Here is your day.`];
  if (d.rentals) {
    lines.push(
      d.rentals.overdue > 0
        ? `${plural(d.rentals.overdue, 'rental')} ${verb(d.rentals.overdue, 'is', 'are')} overdue.`
        : 'Nothing is overdue.',
    );
    if (d.rentals.dueToday > 0) {
      lines.push(
        `${plural(d.rentals.dueToday, 'rental')} ${verb(d.rentals.dueToday, 'is', 'are')} due back today.`,
      );
    }
  }
  if (d.bookings) {
    lines.push(
      d.bookings.startingToday > 0
        ? `${plural(d.bookings.startingToday, 'booking')} ${verb(d.bookings.startingToday, 'starts', 'start')} today.`
        : 'No bookings start today.',
    );
    if (d.bookings.pending > 0) {
      lines.push(
        `${plural(d.bookings.pending, 'booking')} ${verb(d.bookings.pending, 'is', 'are')} waiting for you to confirm.`,
      );
    }
  }
  if (d.maintenance && d.maintenance.overdue > 0) {
    lines.push(
      `${plural(d.maintenance.overdue, 'work order')} ${verb(d.maintenance.overdue, 'is', 'are')} past the planned finish.`,
    );
  }
  if (d.money) {
    lines.push(`${money(d.money.collectedToday)} has been collected today.`);
    if (Number(d.money.pendingPayments) > 0) {
      lines.push(`${money(d.money.pendingPayments)} is still owed.`);
    }
  }
  lines.push('That is your brief.');
  return lines.join('\n');
}

export function generateResponse(context: AiContext, reader: Reader): Draft {
  const links = (...keys: string[]): AiLink[] =>
    keys
      .map((key) => LINKS[key])
      .filter((link): link is NonNullable<typeof link> => !!link && reader.can(link.needs))
      .map(({ label, href }) => ({ label, href }));
  const suggestions = examplesFor(reader.can, 3);
  const money = (amount: string) => cash(reader.currency, amount);

  switch (context.kind) {
    case 'greeting':
      return {
        text: 'Hello. I answer questions from your own records: bookings, rentals, stock, maintenance, money and how to do things here. I only read, I never change anything. Try one of the questions below.',
        facts: [],
        links: [],
        suggestions: examplesFor(reader.can),
        grounding: 'static',
      };

    case 'unknown':
      return notUnderstood(reader);

    case 'how_to': {
      const guide = context.topic ? HOW_TO[context.topic] : undefined;
      if (!guide) {
        return {
          text: 'I can explain how to make a booking, check a rental out or in, take a payment, give a refund, add a customer, plan maintenance, block dates, set prices, invite staff, or add stock. Which one?',
          facts: [],
          links: [],
          suggestions: [
            'How do I check out a rental?',
            'How do I record a payment?',
            'How do I invite staff?',
          ],
          grounding: 'needs_detail',
        };
      }
      return {
        text: guide.steps.map((step, index) => `${index + 1}. ${step}`).join('\n'),
        facts: [],
        links: links(...guide.links),
        suggestions,
        grounding: 'static',
      };
    }

    case 'summary': {
      const d = context.dashboard;
      const facts: AiFact[] = [];
      const lines: string[] = [];
      if (d.bookings) {
        facts.push(
          { label: 'Bookings starting today', value: String(d.bookings.startingToday) },
          { label: 'Waiting for confirmation', value: String(d.bookings.pending) },
          { label: 'Upcoming confirmed', value: String(d.bookings.upcoming) },
        );
        lines.push(
          `${plural(d.bookings.startingToday, 'booking')} start today, and ${plural(d.bookings.pending, 'booking')} ${d.bookings.pending === 1 ? 'is' : 'are'} waiting to be confirmed.`,
        );
      }
      if (d.rentals) {
        facts.push(
          { label: 'Rentals out', value: String(d.rentals.active) },
          { label: 'Due back today', value: String(d.rentals.dueToday) },
          { label: 'Overdue', value: String(d.rentals.overdue) },
        );
        lines.push(
          `${plural(d.rentals.active, 'rental')} ${d.rentals.active === 1 ? 'is' : 'are'} out: ${d.rentals.dueToday} due back today, ${d.rentals.overdue} overdue.`,
        );
      }
      if (d.money) {
        facts.push(
          { label: 'Collected today', value: money(d.money.collectedToday) },
          { label: 'Revenue this month', value: money(d.money.revenueThisMonth) },
          { label: 'Still owed', value: money(d.money.pendingPayments) },
          { label: 'Deposits held', value: money(d.money.depositsHeld) },
        );
        lines.push(
          `${money(d.money.collectedToday)} was collected today. Revenue this month is ${money(d.money.revenueThisMonth)}, with ${money(d.money.pendingPayments)} still owed.`,
        );
      }
      if (d.inventory) {
        facts.push(
          { label: 'Units in use', value: `${d.inventory.inUse} of ${d.inventory.units}` },
          { label: 'Out of service', value: String(d.inventory.outOfService) },
        );
        lines.push(
          `${d.inventory.inUse} of ${plural(d.inventory.units, 'unit')} ${d.inventory.inUse === 1 ? 'is' : 'are'} in use and ${d.inventory.outOfService} out of service.`,
        );
      }
      if (d.maintenance) {
        facts.push({ label: 'Open work orders', value: String(d.maintenance.openWorkOrders) });
        lines.push(
          `${plural(d.maintenance.openWorkOrders, 'work order')} ${d.maintenance.openWorkOrders === 1 ? 'is' : 'are'} open, ${d.maintenance.overdue} past the planned finish.`,
        );
      }
      if (lines.length === 0) {
        return {
          text: 'Your role does not include any of the records a summary is made from, so there is nothing I can show you here.',
          facts: [],
          links: [],
          suggestions,
          grounding: 'empty',
        };
      }
      return {
        text: context.brief
          ? briefText(d, context.partOfDay ?? 'morning', money)
          : lines.join('\n'),
        facts,
        links: links('bookings', 'rentals', 'reports'),
        suggestions,
        grounding: 'grounded',
      };
    }

    case 'overdue': {
      if (context.rows.length === 0) {
        return {
          text: 'No rentals are overdue right now.',
          facts: [{ label: 'Overdue rentals', value: '0' }],
          links: links('rentals'),
          suggestions,
          grounding: 'grounded',
        };
      }
      const shown = context.rows.slice(0, 5);
      const more = context.rows.length - shown.length;
      return {
        text: [
          `${plural(context.rows.length, 'rental')} ${context.rows.length === 1 ? 'is' : 'are'} overdue${context.rows.length === 20 ? ' (showing the 20 longest overdue)' : ''}:`,
          ...shown.map(
            (row) =>
              `• ${row.reference}, ${row.customerName}, ${row.branchName}: due ${when(row.dueAt, reader.timezone)}, late by ${lateBy(row.hoursLate)}`,
          ),
          ...(more > 0 ? [`…and ${more} more.`] : []),
        ].join('\n'),
        facts: [{ label: 'Overdue rentals', value: String(context.rows.length) }],
        links: [
          ...shown.slice(0, 3).map((row) => ({
            label: `Booking ${row.reference}`,
            href: `/app/bookings/${row.bookingId}`,
          })),
          ...links('rentals'),
        ],
        suggestions,
        grounding: 'grounded',
      };
    }

    case 'booking_status': {
      if (!context.reference) {
        return {
          text: 'Which booking? Give me its reference, such as BK-7F3K9Q, and I will look it up.',
          facts: [],
          links: links('bookings'),
          suggestions: [],
          grounding: 'needs_detail',
        };
      }
      const b = context.booking;
      if (!b) {
        return {
          text: `I could not find a booking with the reference ${context.reference} at a branch you work at.`,
          facts: [],
          links: links('bookings'),
          suggestions,
          grounding: 'empty',
        };
      }
      const status = STATUS_WORDS[b.status] ?? b.status.toLowerCase();
      return {
        text: [
          `Booking ${b.reference} for ${b.customerName} is ${status}.`,
          `It runs from ${when(b.startsAt, reader.timezone)} to ${when(b.endsAt, reader.timezone)} at ${b.branchName}.`,
          ...(b.items.length > 0
            ? [`Items: ${b.items.map((item) => `${item.quantity} × ${item.name}`).join(', ')}.`]
            : []),
          ...(b.cancellationReason.trim() ? [`Reason given: ${b.cancellationReason.trim()}`] : []),
        ].join('\n'),
        facts: [
          { label: 'Status', value: status },
          { label: 'Starts', value: when(b.startsAt, reader.timezone) },
          { label: 'Ends', value: when(b.endsAt, reader.timezone) },
          { label: 'Branch', value: b.branchName },
        ],
        links: [{ label: `Open ${b.reference}`, href: `/app/bookings/${b.id}` }],
        suggestions,
        grounding: 'grounded',
      };
    }

    case 'availability': {
      if (!context.product) {
        return {
          text:
            context.products.length > 0
              ? `Which product do you mean? For example: ${context.products.join(', ')}.`
              : 'There are no active products to check yet.',
          facts: [],
          links: links('calendar', 'products'),
          suggestions: [],
          grounding: context.products.length > 0 ? 'needs_detail' : 'empty',
        };
      }
      if (context.results.length === 0) {
        return {
          text: 'You are not assigned to an active branch, so I have no stock to check.',
          facts: [],
          links: [],
          suggestions,
          grounding: 'empty',
        };
      }
      const free = context.results.reduce((sum, row) => sum + row.available, 0);
      const total = context.results.reduce((sum, row) => sum + row.total, 0);
      const issues = [...new Set(context.results.flatMap((row) => row.scheduleIssues))];
      return {
        text: [
          `${context.product.name}: ${free} of ${plural(total, 'unit')} ${free === 1 ? 'is' : 'are'} free for the whole of ${context.period.label.replace(/^on /, '')}.`,
          ...(context.results.length > 1
            ? context.results.map(
                (row) => `• ${row.branch.name}: ${row.available} of ${row.total} free`,
              )
            : []),
          ...(issues.length > 0
            ? [
                `Note: a whole day does not fit the opening times (${issues.join(' ')}) Check the calendar for the hours you need.`,
              ]
            : free < total
              ? [
                  'Units that are booked for only part of that time may still be free at other hours: the calendar shows the gaps.',
                ]
              : []),
        ].join('\n'),
        facts: [
          { label: 'Free', value: `${free} of ${total}` },
          { label: 'Period', value: `${context.period.from} to ${context.period.to}` },
        ],
        links: links('calendar', 'bookings'),
        suggestions,
        grounding: 'grounded',
      };
    }

    case 'inventory': {
      const r = context.report;
      const assets = r.assets.reduce((sum, row) => sum + row.count, 0);
      const resources = r.resources.reduce((sum, row) => sum + row.count, 0);
      if (assets + resources + r.stock.total === 0) {
        return {
          text: 'There is no stock on record yet: no assets, no resources and no counted inventory.',
          facts: [],
          links: links('products', 'assets'),
          suggestions,
          grounding: 'empty',
        };
      }
      const list = (rows: { status: string; count: number }[]) =>
        rows.map((row) => `${row.count} ${row.status.toLowerCase()}`).join(', ');
      return {
        text: [
          ...(assets > 0 ? [`Assets: ${assets} in all (${list(r.assets)}).`] : []),
          ...(resources > 0 ? [`Resources: ${resources} in all (${list(r.resources)}).`] : []),
          ...(r.stock.total > 0
            ? [
                `Counted stock: ${r.stock.total} in all, ${r.stock.unavailable} set aside as unavailable.`,
              ]
            : []),
        ].join('\n'),
        facts: [
          ...r.assets.map((row) => ({
            label: `Assets ${row.status.toLowerCase()}`,
            value: String(row.count),
          })),
          ...r.resources.map((row) => ({
            label: `Resources ${row.status.toLowerCase()}`,
            value: String(row.count),
          })),
          ...(r.stock.total > 0
            ? [
                {
                  label: 'Counted stock',
                  value: `${r.stock.total - r.stock.unavailable} of ${r.stock.total} rentable`,
                },
              ]
            : []),
        ],
        links: links('assets', 'resources', 'reports'),
        suggestions,
        grounding: 'grounded',
      };
    }

    case 'revenue': {
      const s = context.summary;
      return {
        text: [
          `Revenue ${context.period.label} is ${money(s.revenue.total)}: ${money(s.revenue.rental)} from rentals, ${money(s.revenue.lateFees)} late fees, ${money(s.revenue.damages)} damage recoveries and ${money(s.revenue.services)} services.`,
          `${money(s.collections.total)} was collected and ${money(s.refunds.total)} refunded in that time.`,
          `Right now ${money(s.outstanding.total)} is owed on ${plural(s.outstanding.bookings, 'booking')}, and ${money(s.deposits.heldNow)} is held in deposits (deposits are not revenue).`,
        ].join('\n'),
        facts: [
          { label: 'Revenue', value: money(s.revenue.total) },
          { label: 'Collected', value: money(s.collections.total) },
          { label: 'Refunded', value: money(s.refunds.total) },
          { label: 'Tax collected', value: money(s.taxCollected) },
          { label: 'Owed now', value: money(s.outstanding.total) },
          { label: 'Deposits held now', value: money(s.deposits.heldNow) },
        ],
        links: links('finance', 'reports'),
        suggestions,
        grounding: 'grounded',
      };
    }

    case 'usage': {
      const rentable = context.rows.filter((row) => row.units > 0);
      if (rentable.length === 0) {
        return {
          text: 'There are no products with units to rent yet, so there is nothing to measure.',
          facts: [],
          links: links('products'),
          suggestions,
          grounding: 'empty',
        };
      }
      if (context.intent === 'pricing') {
        const findings = pricingFindings(rentable);
        if (findings.length === 0) {
          return {
            text: `Nothing stands out ${context.period.label}: no product was booked at least 70% of the time or at most 15% of it, so I have no price change to suggest.`,
            facts: [{ label: 'Products measured', value: String(rentable.length) }],
            links: links('pricing', 'reports'),
            suggestions,
            grounding: 'grounded',
          };
        }
        const shown = findings.slice(0, 5);
        return {
          text: [
            `From how much each product was booked ${context.period.label}:`,
            ...shown.map(
              (finding) =>
                `• ${finding.direction === 'raise' ? 'Consider raising' : 'Consider lowering'}: ${finding.reason} ${finding.suggestion}`,
            ),
            'These are suggestions only. Nothing changes until you edit a rate under Pricing.',
          ].join('\n'),
          facts: shown.map((finding) => ({
            label: finding.productName,
            value: `${finding.utilizationPercent}% booked`,
          })),
          links: links('pricing', 'reports'),
          suggestions,
          grounding: 'grounded',
        };
      }
      const idle = [...rentable]
        .sort(
          (a, b) =>
            Number(a.utilizationPercent) - Number(b.utilizationPercent) ||
            a.productName.localeCompare(b.productName),
        )
        .slice(0, 5);
      const busy = [...rentable]
        .sort(
          (a, b) =>
            Number(b.utilizationPercent) - Number(a.utilizationPercent) ||
            a.productName.localeCompare(b.productName),
        )
        .slice(0, 3);
      return {
        text: [
          `Share of the time each product was booked ${context.period.label}.`,
          'Least used:',
          ...idle.map(
            (row) =>
              `• ${row.productName}: ${row.utilizationPercent}% (${plural(row.bookings, 'booking')}, ${plural(row.units, 'unit')})`,
          ),
          'Most used:',
          ...busy.map((row) => `• ${row.productName}: ${row.utilizationPercent}%`),
        ].join('\n'),
        facts: idle.map((row) => ({
          label: row.productName,
          value: `${row.utilizationPercent}% booked`,
        })),
        links: links('reports', 'products'),
        suggestions,
        grounding: 'grounded',
      };
    }

    case 'demand': {
      const b = context.bookings;
      if (b.created === 0) {
        return {
          text: `No bookings were made ${context.period.label}, so there is no demand to describe yet.`,
          facts: [{ label: 'Bookings', value: '0' }],
          links: links('reports'),
          suggestions,
          grounding: 'grounded',
        };
      }
      const top = [...context.rows]
        .filter((row) => row.bookings > 0)
        .sort((x, y) => y.bookings - x.bookings || x.productName.localeCompare(y.productName))
        .slice(0, 5);
      const busiest = [...b.byDay].sort(
        (x, y) => y.count - x.count || x.date.localeCompare(y.date),
      )[0];
      const half = Math.floor(b.byDay.length / 2);
      const firstHalf = b.byDay.slice(0, half).reduce((sum, row) => sum + row.count, 0);
      const secondHalf = b.byDay.slice(half).reduce((sum, row) => sum + row.count, 0);
      const trend = b.byDay.length >= 4 ? changePercent(secondHalf, firstHalf) : null;
      return {
        text: [
          `${plural(b.created, 'booking')} ${b.created === 1 ? 'was' : 'were'} made ${context.period.label}, ${b.confirmed} of them confirmed (${b.conversionPercent}%), worth ${money(b.bookedValue)}.`,
          ...(busiest
            ? [`The busiest day for new bookings was ${busiest.date} with ${busiest.count}.`]
            : []),
          ...(trend
            ? [
                `Days with bookings in the later half of the period brought ${trend} compared with the earlier half.`,
              ]
            : []),
          ...(top.length > 0
            ? [
                'Most booked:',
                ...top.map((row) => `• ${row.productName}: ${plural(row.bookings, 'booking')}`),
              ]
            : []),
          ...(b.byCategory[0]
            ? [`Top category by value: ${b.byCategory[0].name} (${money(b.byCategory[0].value)}).`]
            : []),
        ].join('\n'),
        facts: [
          { label: 'Bookings made', value: String(b.created) },
          { label: 'Confirmed', value: `${b.confirmed} (${b.conversionPercent}%)` },
          { label: 'Booked value', value: money(b.bookedValue) },
          { label: 'Average booking', value: money(b.averageValue) },
        ],
        links: links('reports', 'calendar'),
        suggestions,
        grounding: 'grounded',
      };
    }

    case 'maintenance': {
      const r = context.report;
      return {
        text: [
          `${plural(r.workOrders.open, 'work order')} ${r.workOrders.open === 1 ? 'is' : 'are'} open right now, ${r.workOrders.overdue} past the planned finish.`,
          `${context.period.label.replace(/^./, (first) => first.toUpperCase())}: ${r.workOrders.created} created, ${r.workOrders.completed} completed, ${r.requests.opened} requests raised, ${money(r.cost)} spent, ${r.downtimeHours} hours out of service.`,
          ...(r.topUnits.length > 0
            ? [
                'Units with the most work:',
                ...r.topUnits
                  .slice(0, 3)
                  .map(
                    (unit) =>
                      `• ${unit.label} (${unit.productName}): ${plural(unit.workOrders, 'work order')}, ${money(unit.cost)}`,
                  ),
              ]
            : []),
        ].join('\n'),
        facts: [
          { label: 'Open work orders', value: String(r.workOrders.open) },
          { label: 'Past planned finish', value: String(r.workOrders.overdue) },
          { label: 'Completed in period', value: String(r.workOrders.completed) },
          { label: 'Cost in period', value: money(r.cost) },
          { label: 'Hours out of service', value: r.downtimeHours },
        ],
        links: links('maintenance', 'reports'),
        suggestions,
        grounding: 'grounded',
      };
    }

    case 'faq': {
      const b = context.business;
      const missing = (what: string): Draft => ({
        text: `${b.name} has no ${what} written down yet. You can add it under Business settings, and customers will see it on your booking site.`,
        facts: [],
        links: links('settings'),
        suggestions,
        grounding: 'empty',
      });
      const stated = (label: string, text: string): Draft => ({
        text: `${label} for ${b.name}:\n${text.trim()}`,
        facts: [],
        links: links('settings'),
        suggestions,
        grounding: 'grounded',
      });
      switch (context.topic) {
        case 'hours': {
          const days = DAY_NAMES.map(([key, name]) => {
            const day = (
              b.hours as Record<string, { open: string; close: string } | null | undefined>
            )[key];
            return day === undefined
              ? null
              : { name, text: day ? `${day.open} to ${day.close}` : 'closed' };
          }).filter((day): day is { name: string; text: string } => day !== null);
          if (days.length === 0) return missing('opening hours');
          return {
            text: [
              `Opening hours for ${b.name}:`,
              ...days.map((day) => `• ${day.name}: ${day.text}`),
            ].join('\n'),
            facts: days.map((day) => ({ label: day.name, value: day.text })),
            links: links('settings'),
            suggestions,
            grounding: 'grounded',
          };
        }
        case 'cancellation':
          return b.cancellationPolicy.trim()
            ? stated('Cancellation policy', b.cancellationPolicy)
            : missing('cancellation policy');
        case 'payment':
          return b.paymentInstructions.trim()
            ? stated('How customers pay', b.paymentInstructions)
            : missing('payment instructions');
        case 'booking':
          return b.bookingPolicy.trim()
            ? stated('Booking policy', b.bookingPolicy)
            : missing('booking policy');
        case 'rental':
        case 'deposit':
          return b.rentalPolicy.trim()
            ? stated('Rental policy', b.rentalPolicy)
            : missing(
                context.topic === 'deposit' ? 'rental policy covering deposits' : 'rental policy',
              );
        case 'contact': {
          const facts: AiFact[] = [
            ...(b.address ? [{ label: 'Address', value: b.address }] : []),
            ...(b.contactPhone ? [{ label: 'Phone', value: b.contactPhone }] : []),
            ...(b.contactEmail ? [{ label: 'Email', value: b.contactEmail }] : []),
          ];
          if (facts.length === 0) return missing('contact details');
          return {
            text: [
              `Contact details for ${b.name}:`,
              ...facts.map((fact) => `• ${fact.label}: ${fact.value}`),
            ].join('\n'),
            facts,
            links: links('settings'),
            suggestions,
            grounding: 'grounded',
          };
        }
        default:
          return {
            text: 'I can tell you the opening hours, the booking, rental and cancellation policies, how customers pay, and the contact details. Which one?',
            facts: [],
            links: links('settings'),
            suggestions: ['What are our opening hours?', 'What is our cancellation policy?'],
            grounding: 'needs_detail',
          };
      }
    }
  }
}

/** The answer when a question was not understood well enough to act on. */
export function notUnderstood(reader: Reader): Draft {
  return {
    text: 'I am not sure what you are asking, so I will not guess. I can answer questions about bookings, availability, rentals that are overdue, stock, maintenance, revenue, demand, pricing and how to do things here. Try one of the questions below, or rephrase yours.',
    facts: [],
    links: [],
    suggestions: examplesFor(reader.can),
    grounding: 'static',
  };
}

/** The answer when the question is about records this person's role does not include. */
export function notAllowed(intent: AiIntent, reader: Reader): Draft {
  const needs = AI_INTENT_PERMISSIONS[intent];
  return {
    text: `Your role does not include access to ${AI_INTENTS[intent].toLowerCase()}${needs ? ` (it needs the "${needs}" permission)` : ''}, so I cannot answer that. An owner or administrator can change what your role covers.`,
    facts: [],
    links: [],
    suggestions: examplesFor(reader.can, 3),
    grounding: 'static',
  };
}
