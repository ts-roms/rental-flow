import { ArrowLeft, CalendarCheck, Globe, Wallet } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Brand } from '@/components/brand';
import { ThemeToggle } from '@/components/theme-toggle';

const POINTS = [
  {
    icon: CalendarCheck,
    title: 'Bookings without double-booking',
    body: 'Availability is checked by the system, at the counter and online.',
  },
  {
    icon: Wallet,
    title: 'Payments, deposits and refunds',
    body: 'Every peso recorded, with deposits kept apart from income.',
  },
  {
    icon: Globe,
    title: 'Your own booking website',
    body: 'Customers browse, book and follow their rentals themselves.',
  },
] as const;

const FOCUS =
  'rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-foreground/70';

/**
 * The signed-out pages: the form on one side and, from laptop width up, a panel
 * about the product on the other. On smaller screens only the form is shown.
 */
export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside
        aria-label="About RentFlow"
        className="relative hidden flex-col justify-between gap-10 overflow-hidden bg-sidebar p-10 text-sidebar-foreground lg:flex xl:p-14"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-32 -top-32 size-96 rounded-full bg-sidebar-marker/25 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-40 -left-24 size-96 rounded-full bg-sidebar-accent/60 blur-3xl"
        />
        <Link href="/" aria-label="RentFlow home" className={`relative self-start ${FOCUS}`}>
          <Brand subtitle="Rental management" />
        </Link>
        <div className="relative flex max-w-md flex-col gap-8">
          <p className="text-3xl font-bold leading-tight tracking-tight text-balance xl:text-4xl">
            Run your rental business from one place
          </p>
          <ul className="flex flex-col gap-5">
            {POINTS.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-4">
                <span
                  aria-hidden="true"
                  className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/10"
                >
                  <Icon className="size-5" />
                </span>
                <span className="flex flex-col gap-0.5">
                  <span className="font-semibold">{title}</span>
                  <span className="text-sm text-sidebar-muted">{body}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-sm text-sidebar-muted">
          For cars, gowns, courts, equipment, venues and whatever else you rent out.
        </p>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="flex items-center justify-between gap-3 px-5 py-4 sm:px-8">
          <Link
            href="/"
            className="flex items-center gap-1.5 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            <span className="lg:hidden">RentFlow</span>
            <span className="hidden lg:inline">Back to home</span>
          </Link>
          <ThemeToggle />
        </header>
        {/* In this column the form stands without the card's frame. */}
        <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 pb-16 pt-4 sm:px-8 lg:max-w-lg [&_[data-auth-card]]:lg:border-0 [&_[data-auth-card]]:lg:bg-transparent [&_[data-auth-card]]:lg:shadow-none [&_[data-auth-card]_h1]:lg:text-3xl">
          {children}
        </main>
      </div>
    </div>
  );
}
