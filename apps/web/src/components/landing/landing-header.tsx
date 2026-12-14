'use client';

import { Button } from '@rentflow/ui';
import { Menu, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import { Brand } from '@/components/brand';
import { ThemeToggle } from '@/components/theme-toggle';
import { useAuth } from '@/lib/auth';
import { useOnPremises } from '@/lib/deployment';
import { AccountLinks } from './account-links';

const NAV = [
  { href: '#rentals', label: 'Who it’s for' },
  { href: '#features', label: 'Features' },
  { href: '#assistant', label: 'AI Assistant' },
  { href: '#voice', label: 'Voice' },
  { href: '#how', label: 'How it works' },
  { href: '#pricing', label: 'Pricing', cloudOnly: true },
] as const;

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** The landing page's header: the sections to jump to, a menu on small screens, and the way in. */
export function LandingHeader() {
  const onPremises = useOnPremises();
  const { status } = useAuth();
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const items = NAV.filter((item) => !('cloudOnly' in item) || !onPremises);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-6 px-5 sm:px-8">
        <Link href="/" aria-label="RentFlow home" className={`rounded-lg ${FOCUS}`}>
          <Brand subtitle="Rental management" />
        </Link>
        <nav aria-label="Sections" className="hidden flex-1 items-center gap-1 lg:flex">
          {items.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className={`rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground ${FOCUS}`}
            >
              {item.label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <AccountLinks />
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-expanded={open}
            aria-controls={menuId}
            aria-label={open ? 'Close menu' : 'Open menu'}
            onClick={() => setOpen(!open)}
          >
            {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </Button>
        </div>
      </div>
      <div id={menuId} hidden={!open} className="border-t border-border bg-background lg:hidden">
        <nav aria-label="Menu" className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-5 py-3">
          {items.map((item) => (
            <a
              key={item.href}
              href={item.href}
              onClick={() => setOpen(false)}
              className={`rounded-lg px-3 py-3 text-base font-medium hover:bg-muted ${FOCUS}`}
            >
              {item.label}
            </a>
          ))}
          {status !== 'authenticated' && (
            <>
              <Link
                href="/login"
                onClick={() => setOpen(false)}
                className={`rounded-lg px-3 py-3 text-base font-medium hover:bg-muted sm:hidden ${FOCUS}`}
              >
                Sign in
              </Link>
              {!onPremises && (
                <Link
                  href="/register"
                  onClick={() => setOpen(false)}
                  className={`rounded-lg px-3 py-3 text-base font-medium text-primary hover:bg-muted sm:hidden ${FOCUS}`}
                >
                  Create an account
                </Link>
              )}
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
