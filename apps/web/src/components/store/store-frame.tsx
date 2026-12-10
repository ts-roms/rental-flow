'use client';

import { StorefrontErrorCodes, type StoreInfo } from '@rentflow/types';
import { Skeleton } from '@rentflow/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ErrorState } from '@/components/data-state';
import { ThemeToggle } from '@/components/theme-toggle';
import { useAuth } from '@/lib/auth';
import { hasErrorCode } from '@/lib/errors';
import { addressLine } from '@/lib/store';
import { StoreInfoProvider, useStoreInfoQuery, useStoreLinks } from './store-context';
import { StoreImage } from './store-image';
import { StoreNotFound } from './store-not-found';

const focusRing =
  'rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';
const navLink = `${focusRing} px-2 py-1.5 text-sm font-medium text-muted-foreground hover:text-foreground`;

function Header({ info }: { info: StoreInfo }) {
  const { href } = useStoreLinks();
  const { status } = useAuth();
  return (
    <header className="border-b border-border bg-card">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-2 px-4">
        <Link href={href('/')} className={`${focusRing} flex min-w-0 flex-1 items-center gap-2.5`}>
          {info.logoPath && (
            <StoreImage
              path={info.logoPath}
              alt=""
              ratio="aspect-square"
              fit="contain"
              eager
              className="size-8 shrink-0 bg-transparent"
            />
          )}
          <span className="truncate text-base font-semibold tracking-tight">{info.name}</span>
        </Link>
        <nav aria-label="Site" className="flex shrink-0 items-center">
          <Link href={href('/products')} className={navLink}>
            Products
          </Link>
          {status === 'authenticated' ? (
            <Link href={href('/account')} className={navLink}>
              Account
            </Link>
          ) : (
            <Link href={href('/login')} className={navLink}>
              Sign in
            </Link>
          )}
        </nav>
        <ThemeToggle />
      </div>
    </header>
  );
}

function Footer({ info }: { info: StoreInfo }) {
  const { href } = useStoreLinks();
  const address = addressLine([info.addressLine, info.city, info.province]);
  const hasPolicies = Boolean(info.bookingPolicy || info.rentalPolicy || info.cancellationPolicy);
  const link = `${focusRing} underline-offset-4 hover:text-foreground hover:underline`;
  return (
    <footer className="mt-auto border-t border-border bg-card">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="font-semibold text-foreground">{info.name}</p>
          {address && <p>{address}</p>}
          {info.contactPhone && (
            <p>
              <a href={`tel:${info.contactPhone.replace(/[^\d+]/g, '')}`} className={link}>
                {info.contactPhone}
              </a>
            </p>
          )}
          {info.contactEmail && (
            <p className="break-all">
              <a href={`mailto:${info.contactEmail}`} className={link}>
                {info.contactEmail}
              </a>
            </p>
          )}
        </div>
        <nav aria-label="Footer" className="flex flex-col gap-1 sm:items-end">
          <Link href={href('/products')} className={link}>
            Products
          </Link>
          {hasPolicies && (
            <Link href={`${href('/')}#policies`} className={link}>
              Booking and cancellation policies
            </Link>
          )}
          <Link href={href('/account')} className={link}>
            Your account
          </Link>
          <p className="mt-2 text-xs">Online booking by RentFlow</p>
        </nav>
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
        <div className="flex h-14 items-center border-b border-border px-4">
          <Skeleton className="h-6 w-40" />
        </div>
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8">
          <Skeleton className="h-40 w-full" />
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
        <Header info={info.data} />
        <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 py-6 sm:py-8">
          {children}
        </main>
        <Footer info={info.data} />
      </div>
    </StoreInfoProvider>
  );
}
