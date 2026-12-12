import type { AiIntent } from '@rentflow/types';

export interface DetectedPeriod {
  /** Calendar dates in the business timezone, both included. */
  from: string;
  to: string;
  /** How to say it back: "this month", "on 2027-03-01". */
  label: string;
}

export interface Detection {
  intent: AiIntent;
  /** How well the wording matched, 0 to 1. */
  score: number;
  /** A booking reference found in the question, upper case. */
  reference: string | null;
  /** A period or day found in the question. */
  period: DetectedPeriod | null;
  /** For questions about how to do something, or what customers ask. */
  topic: string | null;
}

interface Pattern {
  intent: AiIntent;
  score: number;
  test: RegExp;
}

/** A request for the day laid out in order of what needs doing, rather than the figures. */
const BRIEF =
  /\b(morning brief|brief me|brief for today|start my day|what do i need to know|what('?s| is) on today)\b/;

/**
 * The wording each kind of question is recognised by, strongest first within
 * an intent. Deliberately plain: a pattern either matches or it does not, so
 * the same question always gets the same reading.
 */
const PATTERNS: Pattern[] = [
  { intent: 'booking_status', score: 0.95, test: /\bbk-[a-z0-9]{4,}\b/ },
  {
    intent: 'booking_status',
    score: 0.6,
    test: /\b(status|where|what happened)\b.*\b(booking|reservation)\b/,
  },
  {
    intent: 'overdue',
    score: 0.9,
    test: /\b(overdue|past due|late returns?|not (been )?returned)\b/,
  },
  {
    intent: 'pricing',
    score: 0.88,
    test: /\b(pric(e|es|ing)|rates?)\b.*\b(suggest|recommend|should|raise|lower|increase|decrease|adjust|change)|\bshould (i|we) (raise|lower|increase|decrease)\b/,
  },
  {
    intent: 'pricing',
    score: 0.88,
    test: /\b(suggest|recommend|should|raise|lower|increase|decrease|adjust|change|review)\b.*\b(pric(e|es|ing)|rates?)\b/,
  },
  {
    intent: 'pricing',
    score: 0.72,
    test: /\b(pricing|price (advice|suggestions?|recommendations?))\b/,
  },
  {
    intent: 'utilization',
    score: 0.88,
    test: /\b(utili[sz]ation|under-?(used|utili[sz]ed)|idle|unused|sitting|least (used|rented|booked)|how (much|often) .*\bused)\b/,
  },
  {
    intent: 'demand',
    score: 0.86,
    test: /\b(demand|busiest|peak|popular|trends?|most (rented|booked|popular)|best[- ]sell(ing|ers?))\b/,
  },
  {
    intent: 'maintenance',
    score: 0.86,
    test: /\b(maintenance|repairs?|work orders?|out of service|broken|servic(e|ing) due)\b/,
  },
  {
    intent: 'availability',
    score: 0.84,
    test: /\b(availab(le|ility)|free|vacant|open slots?|can (i|we) (book|rent)|any .* left)\b/,
  },
  {
    intent: 'revenue',
    score: 0.86,
    test: /\b(revenue|income|sales|earn(ed|ings)?|collect(ed|ions)?|takings|how much .*\b(made|make|owed)|outstanding|unpaid)\b/,
  },
  {
    intent: 'faq',
    score: 0.84,
    test: /\b(opening hours|business hours|open(ing)? times?|what time .*\b(open|close)|cancel(lation)? policy|refund policy|rental policy|booking policy|deposit policy|how (do|can) customers pay|payment (options|instructions|methods)|where (are|is) (we|you|the (shop|store|business))|contact (details|number)|our address)\b/,
  },
  {
    intent: 'how_to',
    score: 0.8,
    test: /^(how (do|can|should) (i|we)|how to|where (do|can) (i|we)|what is the way to)\b/,
  },
  {
    intent: 'inventory',
    score: 0.78,
    test: /\b(inventory|stock|how many .*\b(assets?|units?|items?|resources?|courts?|cars?|vehicles?)|assets?|damaged|lost|retired)\b/,
  },
  {
    intent: 'summary',
    score: 0.8,
    test: /\b(summary|summari[sz]e|overview|briefing|brief me|how (are|is) (we|things|business|the business) (doing|going)|what('?s| is) happening|what needs (my )?attention)\b/,
  },
  {
    intent: 'summary',
    score: 0.92,
    test: /\b(morning brief|brief me|brief for today|start my day|what do i need to know|what('?s| is) on today)\b/,
  },
  { intent: 'summary', score: 0.7, test: /^(today|this morning|status)\??$/ },
  {
    intent: 'greeting',
    score: 0.9,
    test: /^(hi|hello|hey|good (morning|afternoon|evening)|thanks|thank you|help|what can you do)\b/,
  },
];

const HOW_TO_TOPICS: [string, RegExp][] = [
  ['check_out', /\b(check[- ]?out|hand[- ]?over|release)\b/],
  ['check_in', /\b(check[- ]?in|return|take back)\b/],
  ['refund', /\b(refund|deposit back|give back)\b/],
  ['payment', /\b(payment|pay|collect|receipt)\b/],
  ['booking', /\b(book|booking|reservation|reserve)\b/],
  ['customer', /\b(customer|client)\b/],
  ['maintenance', /\b(maintenance|repair|work order)\b/],
  ['block', /\b(block|close|blackout|holiday)\b/],
  ['pricing', /\b(price|rate|discount)\b/],
  ['team', /\b(invite|staff|employee|team|role|permission)\b/],
  ['asset', /\b(asset|inventory|stock|item|product|resource)\b/],
];

const FAQ_TOPICS: [string, RegExp][] = [
  ['hours', /\b(hours|open|close|what time)\b/],
  ['cancellation', /\b(cancel|refund)/],
  ['deposit', /\bdeposit\b/],
  ['payment', /\b(pay|payment)\b/],
  ['contact', /\b(where|address|contact|phone|email)\b/],
  ['booking', /\bbooking policy\b/],
  ['rental', /\brental policy\b/],
];

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const addDays = (date: string, days: number): string => {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
};
/** 0 = Monday … 6 = Sunday. */
const weekdayOf = (date: string): number => {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
};
const isRealDate = (value: string): boolean => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const monthStart = (date: string): string => `${date.slice(0, 8)}01`;
const monthEnd = (date: string): string => {
  const [year = 0, month = 1] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
};

/** The period a question names, if any. `today` is the local date of the business. */
export function detectPeriod(text: string, today: string): DetectedPeriod | null {
  const lower = text.toLowerCase();
  const iso = lower.match(
    /\b(\d{4}-\d{2}-\d{2})\b(?:\s*(?:to|until|through|-)\s*(\d{4}-\d{2}-\d{2})\b)?/,
  );
  if (iso?.[1] && isRealDate(iso[1])) {
    const to = iso[2] && isRealDate(iso[2]) && iso[2] >= iso[1] ? iso[2] : iso[1];
    return { from: iso[1], to, label: to === iso[1] ? `on ${iso[1]}` : `from ${iso[1]} to ${to}` };
  }
  const lastDays = lower.match(/\b(?:last|past) (\d{1,3}) days\b/);
  if (lastDays?.[1]) {
    const days = Math.min(Math.max(Number(lastDays[1]), 1), 366);
    return { from: addDays(today, -(days - 1)), to: today, label: `in the last ${days} days` };
  }
  if (/\btomorrow\b/.test(lower)) {
    const day = addDays(today, 1);
    return { from: day, to: day, label: 'tomorrow' };
  }
  if (/\byesterday\b/.test(lower)) {
    const day = addDays(today, -1);
    return { from: day, to: day, label: 'yesterday' };
  }
  if (/\b(today|tonight|right now|now)\b/.test(lower)) {
    return { from: today, to: today, label: 'today' };
  }
  const monday = addDays(today, -weekdayOf(today));
  if (/\bthis week\b/.test(lower)) {
    return { from: monday, to: addDays(monday, 6), label: 'this week' };
  }
  if (/\blast week\b/.test(lower)) {
    return { from: addDays(monday, -7), to: addDays(monday, -1), label: 'last week' };
  }
  if (/\bnext week\b/.test(lower)) {
    return { from: addDays(monday, 7), to: addDays(monday, 13), label: 'next week' };
  }
  if (/\bthis month\b/.test(lower)) {
    return { from: monthStart(today), to: monthEnd(today), label: 'this month' };
  }
  if (/\blast month\b/.test(lower)) {
    const end = addDays(monthStart(today), -1);
    return { from: monthStart(end), to: end, label: 'last month' };
  }
  if (/\bthis year\b/.test(lower)) {
    return { from: `${today.slice(0, 4)}-01-01`, to: today, label: 'this year so far' };
  }
  const named = WEEKDAYS.findIndex((name) => new RegExp(`\\b${name}\\b`).test(lower));
  if (named >= 0) {
    // The next such day, today included.
    const ahead = (named - weekdayOf(today) + 7) % 7;
    const day = addDays(today, ahead);
    return { from: day, to: day, label: `on ${WEEKDAYS[named]} (${day})` };
  }
  return null;
}

const topicOf = (text: string, topics: [string, RegExp][]): string | null =>
  topics.find(([, test]) => test.test(text))?.[0] ?? null;

/**
 * Reads what a question is about from its wording alone. No records are
 * looked at here, and nothing is guessed: wording that matches no pattern is
 * `unknown` with a score of zero.
 */
export function detectIntent(message: string, today: string): Detection {
  const text = message.toLowerCase().replace(/\s+/g, ' ').trim();
  const reference = text.match(/\bbk-[a-z0-9]{4,}\b/)?.[0].toUpperCase() ?? null;
  const period = detectPeriod(text, today);

  let best: Pattern | null = null;
  for (const pattern of PATTERNS) {
    if (pattern.test.test(text) && (!best || pattern.score > best.score)) best = pattern;
  }
  if (!best) return { intent: 'unknown', score: 0, reference, period, topic: null };

  const intent = best.intent;
  let score = best.score;
  // "How do I…" about a known task is a request for instructions, whatever else it mentions.
  const howTo = PATTERNS.find((pattern) => pattern.intent === 'how_to')!;
  if (intent !== 'how_to' && intent !== 'faq' && howTo.test.test(text)) {
    const topic = topicOf(text, HOW_TO_TOPICS);
    if (topic) return { intent: 'how_to', score: 0.85, reference, period, topic };
  }
  if (intent === 'how_to') {
    const topic = topicOf(text, HOW_TO_TOPICS);
    // Instructions for something not recognised are not worth a confident answer.
    if (!topic) score = 0.5;
    return { intent, score, reference, period, topic };
  }
  if (intent === 'faq')
    return { intent, score, reference, period, topic: topicOf(text, FAQ_TOPICS) };
  if (intent === 'summary' && BRIEF.test(text)) {
    return { intent, score, reference, period, topic: 'brief' };
  }
  return { intent, score, reference, period, topic: null };
}
