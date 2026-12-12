import { Button } from '@rentflow/ui';
import {
  AlarmClock,
  ArrowRight,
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
  type LucideIcon,
  MessageCircleQuestion,
  PartyPopper,
  Shirt,
  ShieldCheck,
  Sofa,
  Sparkles,
  Tags,
  TrendingUp,
  Trophy,
  Wallet,
  Wrench,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Brand } from '@/components/brand';
import { AccountLinks } from '@/components/landing/account-links';
import { Pricing } from '@/components/landing/pricing';
import { JsonLd } from '@/components/json-ld';
import { ThemeToggle } from '@/components/theme-toggle';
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

const NAV = [
  { href: '#rentals', label: 'Who it’s for' },
  { href: '#features', label: 'Features' },
  { href: '#assistant', label: 'AI Assistant' },
  { href: '#how', label: 'How it works' },
  { href: '#pricing', label: 'Pricing' },
] as const;

const RENTALS: readonly { icon: LucideIcon; label: string; tone: string }[] = [
  { icon: Car, label: 'Cars and motorcycles', tone: 'bg-chart-blue/15 text-chart-blue' },
  { icon: Shirt, label: 'Dresses and formal wear', tone: 'bg-chart-violet/15 text-chart-violet' },
  { icon: Trophy, label: 'Courts and sports halls', tone: 'bg-chart-good/15 text-chart-good' },
  { icon: Camera, label: 'Cameras and gear', tone: 'bg-chart-orange/15 text-chart-orange' },
  { icon: PartyPopper, label: 'Party and event supplies', tone: 'bg-primary/10 text-primary' },
  { icon: Hammer, label: 'Tools and machinery', tone: 'bg-chart-warning/15 text-chart-warning' },
  { icon: Sofa, label: 'Furniture and appliances', tone: 'bg-chart-blue/15 text-chart-blue' },
  { icon: Tags, label: 'Your own categories', tone: 'bg-chart-violet/15 text-chart-violet' },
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
    <section id={id} aria-labelledby={`${id}-title`} className={`scroll-mt-20 ${className ?? ''}`}>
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
      <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-6 px-5 sm:px-8">
          <Link
            href="/"
            aria-label="RentFlow home"
            className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Brand subtitle="Rental management" />
          </Link>
          <nav aria-label="Sections" className="hidden flex-1 items-center gap-1 lg:flex">
            {NAV.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="rounded-lg px-3 py-2 text-sm font-normal text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {item.label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <AccountLinks />
          </div>
        </div>
      </header>

      <main id="main" className="flex flex-1 flex-col">
        <section aria-labelledby="hero-title" className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-linear-to-b from-primary/10 via-background to-background"
          />
          <div className="mx-auto grid w-full max-w-6xl items-center gap-12 px-5 py-16 sm:px-8 lg:grid-cols-[1.1fr_1fr] lg:py-24">
            <div className="flex flex-col items-start gap-6">
              <p className="rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-muted-foreground">
                One system for every kind of rental
              </p>
              <h1
                id="hero-title"
                className="text-4xl font-black tracking-tight text-balance sm:text-5xl lg:text-6xl"
              >
                Run your rental business from <span className="text-primary">one place</span>
              </h1>
              <p className="max-w-xl text-lg text-muted-foreground text-pretty">
                RentFlow handles bookings, inventory, pricing, payments, deposits and agreements,
                and gives your customers a website to book on. It works for cars, gowns, courts,
                equipment, venues and whatever else you rent out.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <Button asChild size="lg">
                  <Link href="/register">
                    Create your business account
                    <ArrowRight aria-hidden="true" />
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline">
                  <a href="#pricing">See pricing</a>
                </Button>
              </div>
              <p className="text-sm text-muted-foreground">
                Already use RentFlow?{' '}
                <Link
                  href="/login"
                  className="rounded font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Sign in
                </Link>
              </p>
            </div>

            <ul
              aria-label="Kinds of rental RentFlow is used for"
              className="grid grid-cols-2 gap-3 sm:gap-4"
            >
              {RENTALS.map(({ icon: Icon, label, tone }) => (
                <li
                  key={label}
                  className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 shadow-card"
                >
                  <span
                    aria-hidden="true"
                    className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${tone}`}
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
          className="border-y border-border bg-card"
        >
          <ul className="grid gap-5 md:grid-cols-3">
            {[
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
            ].map(({ icon: Icon, title, body }) => (
              <li
                key={title}
                className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-6"
              >
                <span
                  aria-hidden="true"
                  className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary"
                >
                  <Icon className="size-5" />
                </span>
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
        >
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, body }) => (
              <li
                key={title}
                className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-6 shadow-card"
              >
                <span
                  aria-hidden="true"
                  className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary"
                >
                  <Icon className="size-5" />
                </span>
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
              {ASSISTANT.map(({ icon: Icon, title, body, ask }) => (
                <li
                  key={title}
                  className="flex gap-4 rounded-2xl border border-border bg-card p-5 shadow-card"
                >
                  <span
                    aria-hidden="true"
                    className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"
                  >
                    <Icon className="size-5" />
                  </span>
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <h3 className="font-semibold">{title}</h3>
                    <p className="text-sm text-muted-foreground">{body}</p>
                    <p className="text-sm">
                      <span className="sr-only">For example: </span>
                      <q className="rounded-md bg-muted px-2 py-0.5 text-foreground">{ask}</q>
                    </p>
                  </div>
                </li>
              ))}
            </ul>
            <div className="flex h-fit flex-col gap-4 rounded-2xl border border-border bg-card p-6 lg:sticky lg:top-24">
              <h3 className="flex items-center gap-2 font-semibold">
                <Sparkles aria-hidden="true" className="size-5 text-primary" />
                What you can count on
              </h3>
              <ul className="flex flex-col gap-2.5 text-sm">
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
          id="how"
          eyebrow="How it works"
          title="Up and running in three steps"
          className="border-y border-border bg-card"
        >
          <div className="grid gap-10 lg:grid-cols-[1.4fr_1fr]">
            <ol className="grid gap-5 sm:grid-cols-3 lg:grid-cols-1">
              {STEPS.map((step, index) => (
                <li key={step.title} className="flex gap-4">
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
            <div className="flex flex-col gap-4 rounded-2xl border border-border bg-background p-6">
              <h3 className="flex items-center gap-2 font-semibold">
                <ShieldCheck aria-hidden="true" className="size-5 text-primary" />
                Built for a team
              </h3>
              <ul className="flex flex-col gap-2.5 text-sm">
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

        <Section
          id="pricing"
          eyebrow="Pricing"
          title="A plan for the size of your business"
          lead="Start small and move up when you add staff, branches or bookings."
        >
          <Pricing />
        </Section>

        <section aria-labelledby="cta-title" className="px-5 pb-16 sm:px-8 lg:pb-24">
          <div className="mx-auto flex w-full max-w-6xl flex-col items-start gap-6 rounded-3xl bg-sidebar p-8 text-sidebar-foreground sm:p-12 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex max-w-xl flex-col gap-2">
              <h2 id="cta-title" className="text-2xl font-bold tracking-tight sm:text-3xl">
                Ready to put your rentals in order?
              </h2>
              <p className="text-sidebar-muted">
                Create your business account and add your first item today.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button
                asChild
                size="lg"
                className="bg-white text-slate-900 hover:bg-white/90 focus-visible:ring-white focus-visible:ring-offset-sidebar"
              >
                <Link href="/register">
                  Create your account
                  <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
              <Button
                asChild
                size="lg"
                variant="ghost"
                className="text-sidebar-foreground hover:bg-white/10 focus-visible:ring-white focus-visible:ring-offset-sidebar"
              >
                <Link href="/login">Sign in</Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-5 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>© {new Date().getFullYear()} RentFlow. Rental management software.</p>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2">
            {[
              { href: '/login', label: 'Sign in' },
              { href: '/register', label: 'Create an account' },
              { href: '/status', label: 'System status' },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  );
}
