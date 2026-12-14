import {
  AlarmClock,
  BarChart3,
  Boxes,
  CalendarCheck,
  Camera,
  Car,
  Check,
  ClipboardList,
  FileSignature,
  Globe,
  Hammer,
  House,
  type LucideIcon,
  MessageCircleQuestion,
  Mic,
  PartyPopper,
  Shirt,
  ShieldCheck,
  Sparkles,
  Tags,
  TrendingUp,
  Volume2,
  Trophy,
  Wallet,
  Wrench,
} from 'lucide-react';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { CloudOnly } from '@/components/landing/cloud-only';
import { HeroActions } from '@/components/landing/hero-actions';
import { LandingFooter } from '@/components/landing/landing-footer';
import { LandingHeader } from '@/components/landing/landing-header';
import { Pricing } from '@/components/landing/pricing';
import { JsonLd } from '@/components/json-ld';
import { appUrl, SITE_DESCRIPTION, SITE_NAME, SITE_TITLE } from '@/lib/site';

export const metadata: Metadata = {
  title: { absolute: SITE_TITLE },
  description: SITE_DESCRIPTION,
  alternates: { canonical: '/' },
  manifest: '/site.webmanifest',
};

/** What RentFlow is, for search engines. Prices are left out: plans are data and change. */
function structuredData() {
  const APP_URL = appUrl();
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${APP_URL}/#organization`,
        name: SITE_NAME,
        url: APP_URL,
        logo: `${APP_URL}/icons/icon-512.png`,
      },
      {
        '@type': 'WebSite',
        '@id': `${APP_URL}/#website`,
        name: SITE_NAME,
        url: APP_URL,
        publisher: { '@id': `${APP_URL}/#organization` },
      },
      {
        '@type': 'SoftwareApplication',
        name: SITE_NAME,
        url: APP_URL,
        description: SITE_DESCRIPTION,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        publisher: { '@id': `${APP_URL}/#organization` },
      },
    ],
  };
}

const RENTALS: readonly { icon: LucideIcon; label: string }[] = [
  { icon: Car, label: 'Cars and motorcycles' },
  { icon: Shirt, label: 'Dresses and formal wear' },
  { icon: Trophy, label: 'Courts and sports halls' },
  { icon: Camera, label: 'Cameras and gear' },
  { icon: PartyPopper, label: 'Party supplies and furniture' },
  { icon: Hammer, label: 'Tools and machinery' },
  { icon: House, label: 'Houses and rooms' },
  { icon: Tags, label: 'Your own categories' },
];

const FEATURES: readonly { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: CalendarCheck,
    title: 'Bookings without double-booking',
    body: 'Take bookings at the counter or online. Availability is checked by the system itself, so the same car, court or gown is never promised twice.',
  },
  {
    icon: Boxes,
    title: 'Inventory that fits what you rent',
    body: 'Track single items by serial or plate number, counted stock such as chairs and tables, and courts or rooms that are booked by the hour.',
  },
  {
    icon: Tags,
    title: 'Pricing rules you set once',
    body: 'Hourly, daily, weekly and monthly rates, peak and weekend prices, discounts, add-ons, taxes and deposits, worked out the same way every time.',
  },
  {
    icon: Wallet,
    title: 'Payments, deposits and refunds',
    body: 'Record full or partial payments, hold security deposits apart from income, charge late fees and damage, and refund what is left.',
  },
  {
    icon: FileSignature,
    title: 'Hand-over, return and agreements',
    body: 'Check items out and back in with inspections, generate the rental agreement as a PDF, and record the customer’s acknowledgment.',
  },
  {
    icon: Globe,
    title: 'Your own booking website',
    body: 'Every business gets a public page where customers browse, check availability, book, and follow their rentals in a customer portal.',
  },
  {
    icon: Wrench,
    title: 'Maintenance and damage',
    body: 'Raise work orders, schedule servicing, and keep damaged or under-repair items out of new bookings automatically.',
  },
  {
    icon: BarChart3,
    title: 'Reports from your real records',
    body: 'Revenue, collections, deposits held, outstanding balances, utilisation and overdue rentals, by date, branch and category.',
  },
];

/** What the assistant answers. Each line is a kind of question it recognises today. */
const ASSISTANT: readonly { icon: LucideIcon; title: string; body: string; ask: string }[] = [
  {
    icon: CalendarCheck,
    title: 'Availability and bookings',
    body: 'What is free on a date, and where a booking stands, by its reference.',
    ask: 'Is anything available this Saturday?',
  },
  {
    icon: AlarmClock,
    title: 'Overdue rentals',
    body: 'Which rentals are past due, for whom, and by how long.',
    ask: 'Which rentals are overdue?',
  },
  {
    icon: Wallet,
    title: 'Revenue and collections',
    body: 'Income, payments collected and balances still unpaid, for the period you name.',
    ask: 'How much revenue did we make this month?',
  },
  {
    icon: Boxes,
    title: 'Inventory and utilisation',
    body: 'Stock by status, and the items that sit idle or are rented the most.',
    ask: 'Which items are least used?',
  },
  {
    icon: TrendingUp,
    title: 'Demand and pricing suggestions',
    body: 'Your busiest periods and most rented products, with rates worth reviewing.',
    ask: 'Should we raise our prices?',
  },
  {
    icon: Wrench,
    title: 'Maintenance',
    body: 'Open work orders, items out of service, and servicing that is due.',
    ask: 'What maintenance is open?',
  },
  {
    icon: MessageCircleQuestion,
    title: 'Customer questions and how-to',
    body: 'Your opening hours and policies as you set them, and where to do a task in RentFlow.',
    ask: 'What is our cancellation policy?',
  },
  {
    icon: ClipboardList,
    title: 'Daily summary',
    body: 'What is going out, coming back, overdue and unpaid: what needs attention today.',
    ask: 'What needs my attention?',
  },
];

const ASSISTANT_PROMISES = [
  'Answers come from your own records, never from guesses',
  'It only shows what the person asking is allowed to see',
  'It reads and suggests; it never changes a booking, price or payment',
  'Works out of the box, with no outside AI account to set up',
] as const;

/** What speaking to the assistant does today. Recordings are a separate plan feature. */
const VOICE: readonly { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: Mic,
    title: 'Tap the microphone and ask',
    body: 'Say it the way you would to a colleague. Spoken numbers and booking references are turned into digits for you.',
  },
  {
    icon: Volume2,
    title: 'Hear the answer',
    body: 'Answers to spoken questions are read aloud, so you can check the day’s bookings with your hands full at the counter.',
  },
  {
    icon: ShieldCheck,
    title: 'Same rules as typing',
    body: 'A spoken question goes through the same permissions as a typed one, and voice only reads: it never changes a booking, price or payment.',
  },
];

const STEPS: readonly { title: string; body: string }[] = [
  {
    title: 'Set up your business',
    body: 'Create your account, add your branches and staff, and choose what each person may do.',
  },
  {
    title: 'Add what you rent',
    body: 'Pick a category, list your items or courts, and set rates, deposits and booking rules.',
  },
  {
    title: 'Start taking bookings',
    body: 'Book customers at the counter, share your booking page, and run each rental from hand-over to return.',
  },
];

const TRUST = [
  'Each business’s records are kept separate from every other’s',
  'Roles and permissions for owners, managers, cashiers and staff',
  'Several branches under one account',
  'Light and dark themes, on desktop and phone',
] as const;

function Section({
  id,
  eyebrow,
  title,
  lead,
  children,
  className,
}: {
  id: string;
  eyebrow: string;
  title: string;
  lead?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={`scroll-mt-16 ${className ?? ''}`}>
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-5 py-16 sm:px-8 lg:py-24">
        <div className="flex max-w-2xl flex-col gap-3">
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">{eyebrow}</p>
          <h2
            id={`${id}-title`}
            className="text-3xl font-bold tracking-tight text-balance sm:text-4xl"
          >
            {title}
          </h2>
          {lead && <p className="text-lg text-muted-foreground text-pretty">{lead}</p>}
        </div>
        {children}
      </div>
    </section>
  );
}

function IconBadge({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ${className ?? ''}`}
    >
      <Icon className="size-5" />
    </span>
  );
}

const CARD = 'rounded-2xl border border-border bg-card shadow-card';

const KINDS: readonly { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: Car,
    title: 'Single items',
    body: 'Cars, gowns, cameras and machines, each with its own plate, serial number, condition and history.',
  },
  {
    icon: Boxes,
    title: 'Counted stock',
    body: 'Chairs, tables, tents and tools rented by quantity, with the count that is free on any date.',
  },
  {
    icon: Trophy,
    title: 'Courts and spaces',
    body: 'Courts, halls and rooms booked by the hour or half hour, with opening hours and peak prices.',
  },
];

export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <JsonLd data={structuredData()} />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:shadow-raised"
      >
        Skip to content
      </a>
      <LandingHeader />

      <main id="main" className="flex flex-1 flex-col">
        {/* Dark in both themes, like the app's navigation column and the business sites. */}
        <section
          aria-labelledby="hero-title"
          className="relative isolate overflow-hidden bg-sidebar text-sidebar-foreground"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-24 -top-32 -z-10 size-[28rem] rounded-full bg-sidebar-marker/25 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-48 -left-24 -z-10 size-[28rem] rounded-full bg-sidebar-accent/70 blur-3xl"
          />
          <div className="mx-auto grid w-full max-w-6xl items-center gap-12 px-5 py-16 sm:px-8 lg:grid-cols-[1.1fr_1fr] lg:py-24">
            <div className="flex flex-col items-start gap-6">
              <p className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-semibold text-sidebar-muted">
                One system for every kind of rental
              </p>
              <h1
                id="hero-title"
                className="text-4xl font-black tracking-tight text-balance sm:text-5xl lg:text-6xl"
              >
                Run your rental business from one place
              </h1>
              <p className="max-w-xl text-lg text-sidebar-muted text-pretty">
                RentFlow handles bookings, inventory, pricing, payments, deposits and agreements,
                and gives your customers a website to book on. It works for cars, gowns, courts,
                equipment, venues and whatever else you rent out.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <HeroActions />
              </div>
              <CloudOnly>
                <p className="text-sm text-sidebar-muted">
                  Plans for every size of business.{' '}
                  <a
                    href="#pricing"
                    className="rounded font-medium text-sidebar-foreground underline underline-offset-4 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    See pricing
                  </a>
                </p>
              </CloudOnly>
            </div>

            <ul
              aria-label="Kinds of rental RentFlow is used for"
              className="grid grid-cols-2 gap-3 sm:gap-4"
            >
              {RENTALS.map(({ icon: Icon, label }) => (
                <li
                  key={label}
                  className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-sm"
                >
                  <span
                    aria-hidden="true"
                    className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white/10"
                  >
                    <Icon className="size-5" />
                  </span>
                  <span className="text-sm font-semibold leading-snug">{label}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <Section
          id="rentals"
          eyebrow="Who it’s for"
          title="Three ways to rent, one system"
          lead="Different rentals work differently. RentFlow covers all three, so a shop that rents cars, courts and party chairs can run them side by side."
        >
          <ul className="grid gap-5 md:grid-cols-3">
            {KINDS.map(({ icon, title, body }) => (
              <li key={title} className={`${CARD} flex flex-col gap-4 p-6`}>
                <IconBadge icon={icon} />
                <h3 className="text-lg font-semibold">{title}</h3>
                <p className="text-sm text-muted-foreground">{body}</p>
              </li>
            ))}
          </ul>
        </Section>

        <Section
          id="features"
          eyebrow="Features"
          title="Everything from the first booking to the last refund"
          lead="The whole rental, in one place, with the records to back it up."
          className="border-y border-border bg-muted/50"
        >
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map(({ icon, title, body }) => (
              <li key={title} className={`${CARD} flex flex-col gap-3 p-5`}>
                <IconBadge icon={icon} className="size-10" />
                <h3 className="font-semibold">{title}</h3>
                <p className="text-sm text-muted-foreground">{body}</p>
              </li>
            ))}
          </ul>
        </Section>

        <Section
          id="assistant"
          eyebrow="AI Assistant"
          title="Ask your business a question"
          lead="A built-in assistant for owners and staff. Type a question in plain words and it answers from your bookings, stock and payments."
        >
          <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
            <ul className="grid gap-4 sm:grid-cols-2">
              {ASSISTANT.map(({ icon, title, body, ask }) => (
                <li key={title} className={`${CARD} flex gap-4 p-5`}>
                  <IconBadge icon={icon} className="size-10" />
                  <div className="flex min-w-0 flex-col gap-2">
                    <h3 className="font-semibold">{title}</h3>
                    <p className="text-sm text-muted-foreground">{body}</p>
                    <p className="text-sm">
                      <span className="sr-only">For example: </span>
                      <q className="inline-block rounded-2xl rounded-bl-sm bg-secondary px-3 py-1.5 text-secondary-foreground">
                        {ask}
                      </q>
                    </p>
                  </div>
                </li>
              ))}
            </ul>
            <div className={`${CARD} flex h-fit flex-col gap-4 p-6 lg:sticky lg:top-24`}>
              <h3 className="flex items-center gap-2 font-semibold">
                <Sparkles aria-hidden="true" className="size-5 text-primary" />
                What you can count on
              </h3>
              <ul className="flex flex-col gap-3 text-sm">
                {ASSISTANT_PROMISES.map((line) => (
                  <li key={line} className="flex items-start gap-2">
                    <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Section>

        <Section
          id="voice"
          eyebrow="Voice commands"
          title="Ask out loud, hear the answer"
          lead="The assistant listens as well as reads. Speak a question from the counter or the stockroom and it answers from your records."
          className="border-y border-border bg-muted/50"
        >
          <div className="grid gap-8 lg:grid-cols-[1.4fr_1fr]">
            <ul className="grid gap-5 sm:grid-cols-3">
              {VOICE.map(({ icon, title, body }) => (
                <li key={title} className={`${CARD} flex flex-col gap-3 p-5`}>
                  <IconBadge icon={icon} className="size-10" />
                  <h3 className="font-semibold">{title}</h3>
                  <p className="text-sm text-muted-foreground">{body}</p>
                </li>
              ))}
            </ul>
            <div className={`${CARD} flex h-fit flex-col gap-4 p-6`}>
              <h3 className="flex items-center gap-2 font-semibold">
                <Mic aria-hidden="true" className="size-5 text-primary" />
                Good to know
              </h3>
              <ul className="flex flex-col gap-3 text-sm">
                <li className="flex items-start gap-2">
                  <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
                  Part of the AI assistant, so it comes with the plans that include it
                </li>
                <li className="flex items-start gap-2">
                  <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
                  Plans with recorded voice questions also understand Filipino and mixed English
                </li>
                <li className="flex items-start gap-2">
                  <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
                  Needs a browser that supports speech, such as Chrome or Edge
                </li>
              </ul>
            </div>
          </div>
        </Section>

        <Section
          id="how"
          eyebrow="How it works"
          title="Up and running in three steps"
        >
          <div className="grid gap-8 lg:grid-cols-[1.4fr_1fr]">
            <ol className="grid gap-5 sm:grid-cols-3 lg:grid-cols-1">
              {STEPS.map((step, index) => (
                <li key={step.title} className={`${CARD} flex gap-4 p-5`}>
                  <span
                    aria-hidden="true"
                    className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground"
                  >
                    {index + 1}
                  </span>
                  <div className="flex flex-col gap-1">
                    <h3 className="font-semibold">{step.title}</h3>
                    <p className="text-sm text-muted-foreground">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className={`${CARD} flex h-fit flex-col gap-4 p-6`}>
              <h3 className="flex items-center gap-2 font-semibold">
                <ShieldCheck aria-hidden="true" className="size-5 text-primary" />
                Built for a team
              </h3>
              <ul className="flex flex-col gap-3 text-sm">
                {TRUST.map((line) => (
                  <li key={line} className="flex items-start gap-2">
                    <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Section>

        <CloudOnly>
          <Section
            id="pricing"
            eyebrow="Pricing"
            title="A plan for the size of your business"
            lead="Start small and move up when you add staff, branches or bookings."
          >
            <Pricing />
          </Section>
        </CloudOnly>

        <section aria-labelledby="cta-title" className="px-5 pb-16 pt-4 sm:px-8 lg:pb-24">
          <div className="relative isolate mx-auto flex w-full max-w-6xl flex-col items-start gap-6 overflow-hidden rounded-3xl bg-sidebar p-8 text-sidebar-foreground sm:p-12 lg:flex-row lg:items-center lg:justify-between">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-20 -top-28 -z-10 size-80 rounded-full bg-sidebar-marker/25 blur-3xl"
            />
            <div className="flex max-w-xl flex-col gap-2">
              <h2 id="cta-title" className="text-2xl font-bold tracking-tight sm:text-3xl">
                Ready to put your rentals in order?
              </h2>
              <p className="text-sidebar-muted">
                Add your first item and take your first booking today.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <HeroActions />
            </div>
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}
