'use client';

import Link from 'next/link';
import { Brand } from '@/components/brand';
import { useOnPremises } from '@/lib/deployment';

const FOCUS =
  'rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** The landing page's footer. Sign-up is left out of a self-hosted installation. */
export function LandingFooter() {
  const onPremises = useOnPremises();
  const links = [
    { href: '/login', label: 'Sign in' },
    ...(onPremises ? [] : [{ href: '/register', label: 'Create an account' }]),
    { href: '/status', label: 'System status' },
  ];
  return (
    <footer className="border-t border-border bg-card">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-5 py-10 text-sm text-muted-foreground sm:flex-row sm:items-start sm:justify-between sm:px-8">
        <div className="flex max-w-sm flex-col gap-3">
          <Link
            href="/"
            aria-label="RentFlow home"
            className="self-start rounded-lg text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Brand subtitle="Rental management" />
          </Link>
          <p className="text-pretty">
            Bookings, inventory, pricing, payments and agreements for cars, gowns, courts,
            equipment, venues and whatever else you rent out.
          </p>
        </div>
        <nav aria-label="Footer" className="flex flex-col gap-2.5 sm:items-end">
          {links.map((item) => (
            <Link key={item.href} href={item.href} className={FOCUS}>
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
      <div className="border-t border-border">
        <p className="mx-auto w-full max-w-6xl px-5 py-4 text-xs text-muted-foreground sm:px-8">
          © {new Date().getFullYear()} RentFlow. Rental management software.
        </p>
      </div>
    </footer>
  );
}
