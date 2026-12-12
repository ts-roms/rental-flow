import { AI_INTENT_PERMISSIONS, type UtilizationRow } from '@rentflow/types';
import { describe, expect, it } from 'vitest';
import {
  matchProduct,
  partOfDay,
  type AiContext,
} from '../application/context-retrieval.service.js';
import { scoreConfidence } from './confidence-scorer.js';
import { detectIntent, detectPeriod } from './intent-detector.js';
import {
  briefText,
  cash,
  EXAMPLES,
  examplesFor,
  generateResponse,
  notAllowed,
} from './response-generator.js';
import { changePercent, pricingFindings } from './rule-engine.js';

// A Thursday.
const TODAY = '2026-12-10';
const intentOf = (text: string) => detectIntent(text, TODAY).intent;

describe('reading what a question is about', () => {
  it.each([
    ['Which rentals are overdue?', 'overdue'],
    ['what has not been returned yet', 'overdue'],
    ['Where is booking BK-7F3K9Q?', 'booking_status'],
    ['How much revenue did we make this month?', 'revenue'],
    ['what is still unpaid', 'revenue'],
    ['Should we raise prices on the tents?', 'pricing'],
    ['Which products are underused?', 'utilization'],
    ['What is in demand this month?', 'demand'],
    ['What maintenance is open?', 'maintenance'],
    ['Is the party tent available tomorrow?', 'availability'],
    ['How many assets are damaged?', 'inventory'],
    ['What are our opening hours?', 'faq'],
    ['What is our cancellation policy?', 'faq'],
    ['Give me a summary of today', 'summary'],
    ['How do I check out a rental?', 'how_to'],
    ['How do I record a payment?', 'how_to'],
    ['hello', 'greeting'],
    ['purple monkey dishwasher', 'unknown'],
  ])('%s → %s', (text, intent) => {
    expect(intentOf(text)).toBe(intent);
  });

  it('understands every question it offers as an example, for the records the example needs', () => {
    for (const example of EXAMPLES) {
      const read = detectIntent(example.text, TODAY);
      expect(read.score, example.text).toBeGreaterThanOrEqual(0.7);
      expect(AI_INTENT_PERMISSIONS[read.intent], example.text).toBe(example.needs);
    }
  });

  it('gives the same reading every time, and scores wording it does not know as zero', () => {
    const first = detectIntent('Which rentals are overdue?', TODAY);
    expect(detectIntent('Which rentals are overdue?', TODAY)).toEqual(first);
    expect(first.score).toBeGreaterThanOrEqual(0.7);
    expect(detectIntent('purple monkey dishwasher', TODAY).score).toBe(0);
  });

  it('finds a booking reference whatever its case', () => {
    expect(detectIntent('status of bk-7f3k9q please', TODAY).reference).toBe('BK-7F3K9Q');
    expect(detectIntent('what is the status of my booking', TODAY).reference).toBeNull();
  });

  it('names the task a how-to question is about, and is unsure when it cannot', () => {
    expect(detectIntent('How do I refund a deposit?', TODAY)).toMatchObject({
      intent: 'how_to',
      topic: 'refund',
    });
    const vague = detectIntent('How do I fly a kite?', TODAY);
    expect(vague).toMatchObject({ intent: 'how_to', topic: null });
    expect(vague.score).toBeLessThan(0.7);
  });
});

describe('reading a period', () => {
  it.each([
    ['today', '2026-12-10', '2026-12-10'],
    ['tomorrow', '2026-12-11', '2026-12-11'],
    ['yesterday', '2026-12-09', '2026-12-09'],
    ['this week', '2026-12-07', '2026-12-13'],
    ['last week', '2026-11-30', '2026-12-06'],
    ['next week', '2026-12-14', '2026-12-20'],
    ['this month', '2026-12-01', '2026-12-31'],
    ['last month', '2026-11-01', '2026-11-30'],
    ['in the last 7 days', '2026-12-04', '2026-12-10'],
    ['on saturday', '2026-12-12', '2026-12-12'],
    ['on thursday', '2026-12-10', '2026-12-10'],
    ['on 2027-03-02', '2027-03-02', '2027-03-02'],
    ['from 2027-03-01 to 2027-03-05', '2027-03-01', '2027-03-05'],
  ])('%s', (text, from, to) => {
    expect(detectPeriod(text, TODAY)).toMatchObject({ from, to });
  });

  it('ignores dates that do not exist and text with no period', () => {
    expect(detectPeriod('on 2027-02-31', TODAY)).toBeNull();
    expect(detectPeriod('which products are underused', TODAY)).toBeNull();
  });
});

describe('confidence', () => {
  it('is the wording score, lowered when the records could not fully answer', () => {
    expect(scoreConfidence(0.9, 'grounded')).toBe(0.9);
    expect(scoreConfidence(0.9, 'static')).toBe(0.9);
    expect(scoreConfidence(0.9, 'empty')).toBe(0.86);
    expect(scoreConfidence(0.9, 'needs_detail')).toBe(0.81);
    expect(scoreConfidence(0.6, 'needs_detail')).toBe(0.54);
    expect(scoreConfidence(5, 'grounded')).toBe(1);
    expect(scoreConfidence(-1, 'grounded')).toBe(0);
  });
});

const row = (name: string, percent: string, bookings: number, units = 2): UtilizationRow => ({
  productId: name,
  productName: name,
  categoryName: 'Category',
  inventoryModel: 'SERIALIZED',
  units,
  bookings,
  bookedHours: '0.0',
  availableHours: '0.0',
  utilizationPercent: percent,
  bookedValue: '0.00',
});

describe('rules', () => {
  it('suggests raising what is nearly always booked and lowering what is idle, strongest first', () => {
    const findings = pricingFindings([
      row('Idle', '3.0', 1),
      row('Busy', '80.0', 20),
      row('Busiest', '95.0', 30),
      row('Middling', '40.0', 9),
      row('Nothing to rent', '0.0', 0, 0),
      row('Idlest', '0.0', 0),
    ]);
    expect(findings.map((f) => [f.productName, f.direction])).toEqual([
      ['Busiest', 'raise'],
      ['Busy', 'raise'],
      ['Idlest', 'lower'],
      ['Idle', 'lower'],
    ]);
    expect(findings[0]!.reason).toContain('95.0%');
  });

  it('works out a change, and has none from nothing', () => {
    expect(changePercent(15, 10)).toBe('+50.0%');
    expect(changePercent(5, 10)).toBe('-50.0%');
    expect(changePercent(5, 0)).toBeNull();
  });
});

describe('matching a product by name', () => {
  const products = [{ name: 'Party Tent' }, { name: 'Toyota Vios 2022' }, { name: 'Court 1' }];
  it('finds a product named in full, in part, or in the plural', () => {
    expect(matchProduct('is the party tent free tomorrow', products)?.name).toBe('Party Tent');
    expect(matchProduct('any tents available on saturday?', products)?.name).toBe('Party Tent');
    expect(matchProduct('is the vios available', products)).toBeNull();
    expect(matchProduct('is the toyota vios available', products)?.name).toBe('Toyota Vios 2022');
    expect(matchProduct('is anything available', products)).toBeNull();
  });
});

describe('writing answers', () => {
  const all = { timezone: 'Asia/Manila', currency: 'PHP', can: () => true };
  const none = { ...all, can: () => false };

  it('formats money', () => {
    expect(cash('PHP', '1234567.50')).toBe('PHP 1,234,567.50');
    expect(cash('PHP', '-950.00')).toBe('-PHP 950.00');
    expect(cash('PHP', '0.00')).toBe('PHP 0.00');
  });

  it('offers only the questions and links a role covers', () => {
    expect(examplesFor(() => false)).toEqual([
      'Give me a summary of today',
      'How do I check out a rental?',
    ]);
    const context: AiContext = { kind: 'overdue', rows: [] };
    expect(generateResponse(context, all).links).toEqual([
      { label: 'Rentals', href: '/app/rentals' },
    ]);
    expect(generateResponse(context, none).links).toEqual([]);
  });

  it('says so when there is nothing, and asks when something is missing', () => {
    expect(generateResponse({ kind: 'overdue', rows: [] }, all)).toMatchObject({
      text: 'No rentals are overdue right now.',
      grounding: 'grounded',
    });
    expect(
      generateResponse({ kind: 'booking_status', reference: null, booking: null }, all).grounding,
    ).toBe('needs_detail');
    expect(
      generateResponse({ kind: 'booking_status', reference: 'BK-222222', booking: null }, all),
    ).toMatchObject({ grounding: 'empty' });
  });

  it('refuses by naming the permission, with no figures', () => {
    const refusal = notAllowed('revenue', none);
    expect(refusal.text).toContain('finance.read');
    expect(refusal.facts).toEqual([]);
    expect(refusal.text).not.toMatch(/\d/);
  });
});

describe('the morning brief', () => {
  const metrics = (over: Record<string, unknown> = {}) =>
    ({
      asOf: '2026-12-10T00:00:00Z',
      timezone: 'Asia/Manila',
      currency: 'PHP',
      bookings: { thisMonth: 9, pending: 2, upcoming: 4, startingToday: 3 },
      rentals: { active: 5, overdue: 1, dueToday: 2 },
      customers: null,
      money: {
        revenueThisMonth: '90000.00',
        collectedToday: '1500.00',
        pendingPayments: '4000.00',
        depositsHeld: '0.00',
      },
      inventory: null,
      maintenance: { openWorkOrders: 3, overdue: 0 },
      branches: null,
      ...over,
    }) as never;
  const money = (amount: string) => cash('PHP', amount);

  it.each([
    'Brief me',
    'give me my morning brief',
    'start my day',
    'what do I need to know today',
    "what's on today",
  ])('reads "%s" as a request for the brief', (text) => {
    const found = detectIntent(text, TODAY);
    expect(found.intent).toBe('summary');
    expect(found.topic).toBe('brief');
  });

  it('keeps a plain summary request as the figures', () => {
    expect(detectIntent('Give me a summary of today', TODAY).topic).toBeNull();
  });

  it('puts what is late first and reads in whole sentences', () => {
    const text = briefText(metrics(), 'morning', money);
    const lines = text.split('\n');
    expect(lines[0]).toBe('Good morning. Here is your day.');
    expect(lines[1]).toBe('1 rental is overdue.');
    expect(lines).toContain('2 rentals are due back today.');
    expect(lines).toContain('3 bookings start today.');
    expect(lines).toContain('2 bookings are waiting for you to confirm.');
    expect(lines).toContain('PHP 4,000.00 is still owed.');
    expect(lines.at(-1)).toBe('That is your brief.');
  });

  it('says so when nothing is late, and leaves out what the role cannot see', () => {
    const text = briefText(
      metrics({
        rentals: { active: 0, overdue: 0, dueToday: 0 },
        money: null,
        bookings: null,
        maintenance: null,
      }),
      'evening',
      money,
    );
    expect(text).toBe('Good evening. Here is your day.\nNothing is overdue.\nThat is your brief.');
  });

  it('names the part of the day by the business clock', () => {
    // 22:00 UTC is 06:00 the next day in Manila.
    expect(partOfDay(new Date('2026-12-09T22:00:00Z'), 'Asia/Manila')).toBe('morning');
    expect(partOfDay(new Date('2026-12-10T05:00:00Z'), 'Asia/Manila')).toBe('afternoon');
    expect(partOfDay(new Date('2026-12-10T12:00:00Z'), 'Asia/Manila')).toBe('evening');
  });
});
