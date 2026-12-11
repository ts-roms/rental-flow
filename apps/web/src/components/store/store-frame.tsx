'use client';

import { StorefrontErrorCodes, type StoreInfo } from '@rentflow/types';
import { Button, Skeleton } from '@rentflow/ui';
import { Clock, Mail, MapPin, Menu, Phone, UserRound, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { ErrorState } from '@/components/data-state';
import { ThemeToggle } from '@/components/theme-toggle';
import { useAuth } from '@/lib/auth';
import { hasErrorCode } from '@/lib/errors';
import { addressLine, openingHours } from '@/lib/store';
import { StoreInfoProvider, useStoreInfoQuery, useStoreLinks } from './store-context';
import { StoreNotFound } from './store-not-found';
import { FOCUS_RING, StoreMark } from './store-ui';
import { PageTransition } from '@/components/page-transition';

const phoneHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

function Header({ info }: { info: StoreInfo }) {
  const { href, inner } = useStoreLinks();
  const { status } = useAuth();
  const pathname = usePathname();
  const current = inner(pathname);
  const menuId = useId();
  // The menu belongs to the page it was opened on: moving to another page closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const close = () => setOpenOn(null);
  const signedIn = status === 'authenticated';
  const hasPolicies = Boolean(info.bookingPolicy || info.rentalPolicy || info.cancellationPolicy);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenOn(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const pages = [
    { href: href('/'), label: 'Home', active: current === '/' },
    {
      href: href('/products'),
      label: 'Products',
      active: current === '/products' || current.startsWith('/products/'),
    },
    { href: `${href('/')}#contact`, label: 'Contact', active: false },
  ];
  const account = signedIn
    ? [{ href: href('/account'), label: 'Account', active: current.startsWith('/account') }]
    : [
        { href: href('/login'), label: 'Sign in', active: current === '/login' },
        { href: href('/register'), label: 'Create account', active: current === '/register' },
      ];

  const desktopLink = (active: boolean) =>
    `rounded-lg px-3 py-2 text-sm font-medium transition-colors ${FOCUS_RING} ${
      active
        ? 'bg-secondary text-secondary-foreground'
        : 'text-muted-foreground hover:text-foreground'
    }`;
  const menuLink = (active: boolean) =>
    `flex items-center rounded-lg px-3 py-3 text-base font-medium ${FOCUS_RING} ${
      active ? 'bg-secondary text-secondary-foreground' : 'hover:bg-muted'
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-2 px-4 sm:gap-4 sm:px-6">
        <Link
          href={href('/')}
          onClick={close}
          className={`flex min-w-0 items-center gap-3 rounded-lg ${FOCUS_RING}`}
        >
          <StoreMark name={info.name} logoPath={info.logoPath} />
          <span className="truncate text-lg font-bold tracking-tight">{info.name}</span>
        </Link>

        <nav aria-label="Site" className="ml-4 hidden items-center gap-1 md:flex">
          {pages.map((page) => (
            <Link
              key={page.label}
              href={page.href}
              aria-current={page.active ? 'page' : undefined}
              className={desktopLink(page.active)}
            >
              {page.label}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
          <ThemeToggle />
          <div className="hidden items-center gap-2 md:flex">
            {signedIn ? (
              <Button asChild variant="outline">
                <Link href={href('/account')}>
                  <UserRound aria-hidden="true" />
                  Account
                </Link>
              </Button>
            ) : (
              <>
                <Button asChild variant="ghost">
                  <Link href={href('/login')}>Sign in</Link>
                </Button>
                <Button asChild>
                  <Link href={href('/register')}>Create account</Link>
                </Button>
              </>
            )}
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            aria-expanded={open}
            aria-controls={menuId}
            aria-label={open ? 'Close menu' : 'Open menu'}
            onClick={() => setOpenOn(open ? null : pathname)}
          >
            {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </Button>
        </div>
      </div>

      <div id={menuId} hidden={!open} className="border-t border-border bg-background md:hidden">
        <nav aria-label="Menu" className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 py-3">
          {pages.map((page) => (
            <Link
              key={page.label}
              href={page.href}
              onClick={close}
              aria-current={page.active ? 'page' : undefined}
              className={menuLink(page.active)}
            >
              {page.label}
            </Link>
          ))}
          {hasPolicies && (
            <Link href={`${href('/')}#policies`} onClick={close} className={menuLink(false)}>
              Policies
            </Link>
          )}
          <div className="my-1 border-t border-border" />
          {account.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              onClick={close}
              aria-current={item.active ? 'page' : undefined}
              className={menuLink(item.active)}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}

function FooterColumn({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      {children}
    </div>
  );
}

function Footer({ info }: { info: StoreInfo }) {
  const { href } = useStoreLinks();
  const { status } = useAuth();
  const address = addressLine([info.addressLine, info.city, info.province]);
  const hasPolicies = Boolean(info.bookingPolicy || info.rentalPolicy || info.cancellationPolicy);
  const link = `rounded underline-offset-4 hover:text-foreground hover:underline ${FOCUS_RING}`;
  const row = 'flex items-start gap-2.5';
  const icon = 'mt-0.5 size-4 shrink-0';
  return (
    <footer className="mt-auto border-t border-border bg-card">
      <div className="mx-auto grid w-full max-w-6xl gap-x-8 gap-y-10 px-4 py-12 text-sm text-muted-foreground sm:grid-cols-2 sm:px-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <StoreMark name={info.name} logoPath={info.logoPath} />
            <p className="min-w-0 break-words text-base font-bold tracking-tight text-foreground">
              {info.name}
            </p>
          </div>
          {info.tagline && <p className="max-w-sm text-pretty">{info.tagline}</p>}
          <ul className="flex flex-col gap-2">
            {address && (
              <li className={row}>
                <MapPin aria-hidden="true" className={icon} />
                <span className="min-w-0 break-words">{address}</span>
              </li>
            )}
            {info.contactPhone && (
              <li className={row}>
                <Phone aria-hidden="true" className={icon} />
                <a href={phoneHref(info.contactPhone)} className={link}>
                  {info.contactPhone}
                </a>
              </li>
            )}
            {info.contactEmail && (
              <li className={row}>
                <Mail aria-hidden="true" className={icon} />
                <a href={`mailto:${info.contactEmail}`} className={`${link} min-w-0 break-all`}>
                  {info.contactEmail}
                </a>
              </li>
            )}
          </ul>
        </div>

        <FooterColumn title="Opening hours">
          <dl className="flex flex-col gap-1.5">
            {openingHours(info.businessHours).map((day) => (
              <div key={day.day} className="flex justify-between gap-4">
                <dt>{day.day}</dt>
                <dd className="text-right tabular-nums text-foreground">{day.hours}</dd>
              </div>
            ))}
          </dl>
          <p className="flex items-center gap-1.5 text-xs">
            <Clock aria-hidden="true" className="size-3.5 shrink-0" />
            {info.timezone} time
          </p>
        </FooterColumn>

        {info.branches.length > 0 && (
          <FooterColumn title={info.branches.length === 1 ? 'Branch' : 'Branches'}>
            <ul className="flex flex-col gap-3">
              {info.branches.map((branch) => {
                const where = addressLine([branch.addressLine, branch.city, branch.province]);
                return (
                  <li key={branch.id} className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-medium text-foreground">{branch.name}</span>
                    {where && <span className="break-words">{where}</span>}
                    {branch.phone && (
                      <a href={phoneHref(branch.phone)} className={`${link} self-start`}>
                        {branch.phone}
                      </a>
                    )}
                  </li>
                );
              })}
            </ul>
          </FooterColumn>
        )}

        <FooterColumn title="Explore">
          <nav aria-label="Footer" className="flex flex-col items-start gap-2">
            <Link href={href('/products')} className={link}>
              Products
            </Link>
            {hasPolicies && (
              <Link href={`${href('/')}#policies`} className={link}>
                Booking and cancellation policies
              </Link>
            )}
            <Link href={`${href('/')}#contact`} className={link}>
              Contact and locations
            </Link>
            <Link href={href('/account')} className={link}>
              Your account
            </Link>
            {status !== 'authenticated' && (
              <Link href={href('/register')} className={link}>
                Create an account
              </Link>
            )}
          </nav>
        </FooterColumn>
      </div>
      <div className="border-t border-border">
        <p className="mx-auto w-full max-w-6xl px-4 py-4 text-xs text-muted-foreground sm:px-6">
          Online booking by RentFlow
        </p>
      </div>
    </footer>
  );
}

/**
 * The public site's own layout: the business's header and footer around the
 * page. Pages inside it can rely on the business being known.
 */
export function StoreFrame({ children }: { children: ReactNode }) {
  const info = useStoreInfoQuery();

  if (hasErrorCode(info.error, StorefrontErrorCodes.STORE_NOT_FOUND)) return <StoreNotFound />;

  if (info.isPending) {
    return (
      <div role="status" aria-label="Loading the site" className="flex min-h-dvh flex-col">
        <div className="border-b border-border">
          <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-3 px-4 sm:px-6">
            <Skeleton className="size-9 rounded-xl" />
            <Skeleton className="h-6 w-40" />
          </div>
        </div>
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10">
          <Skeleton className="h-64 w-full rounded-3xl" />
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-8 w-1/2" />
        </div>
      </div>
    );
  }

  if (info.isError) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center">
        <ErrorState
          subject="this site"
          error={info.error}
          onRetry={() => void info.refetch()}
          retrying={info.isFetching}
        />
      </main>
    );
  }

  return (
    <StoreInfoProvider info={info.data}>
      <div className="flex min-h-dvh flex-col">
        <a
          href="#store-main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:shadow-raised"
        >
          Skip to content
        </a>
        <Header info={info.data} />
        <main
          id="store-main"
          className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-6 sm:px-6 sm:py-10"
        >
          <PageTransition className="flex min-w-0 flex-1 flex-col gap-8">{children}</PageTransition>
        </main>
        <Footer info={info.data} />
      </div>
    </StoreInfoProvider>
  );
}
