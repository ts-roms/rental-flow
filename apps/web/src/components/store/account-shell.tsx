'use client';

import { ApiError } from '@rentflow/sdk';
import type { PortalProfile, PortalSession } from '@rentflow/types';
import { Alert, Button, Card, CardContent, Skeleton } from '@rentflow/ui';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { ErrorState } from '@/components/data-state';
import { useAuth, type AuthStatus } from '@/lib/auth';
import { usePortalUnread } from './account-notifications';
import {
  JoinForm,
  StoreSignOutButton,
  usePortalSession,
  VerifyEmailPrompt,
} from './portal-session';
import { useStore } from './store-context';

/**
 * Sends a signed-out visitor to the store's sign-in page, to come back to the
 * page they are on. Returns the session status for the caller to render by.
 */
export function useRequireSignIn(): AuthStatus {
  const { status } = useAuth();
  const { loginHref, inner } = useStore();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.replace(loginHref(inner(pathname) + window.location.search));
    }
  }, [status, pathname, router, loginHref, inner]);

  return status;
}

/** Loads who is signed in as this business knows them, sending expired sessions to sign in. */
export function useSignedInPortal() {
  const status = useRequireSignIn();
  const { refresh } = useAuth();
  const portal = usePortalSession({ enabled: status === 'authenticated' });

  // The session ended on the server while the page was open: re-read it, which leads to sign-in.
  const expired = portal.error instanceof ApiError && portal.error.status === 401;
  useEffect(() => {
    if (expired) refresh();
  }, [expired, refresh]);

  return { status, portal, expired };
}

interface PortalValue {
  session: PortalSession;
  customer: PortalProfile;
}

const PortalContext = createContext<PortalValue | null>(null);

/** The signed-in customer. Only for components rendered inside the account area. */
export function usePortal(): PortalValue {
  const value = useContext(PortalContext);
  if (!value) throw new Error('usePortal must be used inside the account area');
  return value;
}

const NOTIFICATIONS_PATH = '/account/notifications';

const NAV = [
  { path: '/account', label: 'Overview', exact: true },
  { path: '/account/bookings', label: 'Bookings', exact: false },
  { path: '/account/requests', label: 'Requests', exact: false },
  { path: NOTIFICATIONS_PATH, label: 'Notifications', exact: false },
  { path: '/account/profile', label: 'Profile', exact: false },
] as const;

function AccountNav() {
  const { href, inner } = useStore();
  const current = inner(usePathname());
  const unread = usePortalUnread().data?.unread ?? 0;
  return (
    // Scrolls sideways on a narrow phone instead of wrapping or overflowing the page.
    <nav aria-label="Account" className="-mx-4 overflow-x-auto border-b border-border px-4">
      <ul className="flex min-w-max gap-1">
        {NAV.map((item) => {
          const active = item.exact
            ? current === item.path
            : current === item.path || current.startsWith(`${item.path}/`);
          return (
            <li key={item.path}>
              <Link
                href={href(item.path)}
                aria-current={active ? 'page' : undefined}
                className={`-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
                  active
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                {item.label}
                {item.path === NOTIFICATIONS_PATH && unread > 0 && (
                  <span className="rounded-full bg-primary px-1.5 py-0.5 text-xs font-semibold leading-none text-primary-foreground tabular-nums">
                    {unread > 99 ? '99+' : unread}
                    <span className="sr-only"> unread</span>
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function AccountSkeleton() {
  return (
    <div role="status" aria-label="Loading your account" className="flex flex-col gap-4">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

/**
 * The signed-in area of a store: its own navigation, and the steps a person
 * must finish before there is an account to show (joining the business,
 * confirming an email address the business already has on record).
 */
export function AccountShell({ children }: { children: ReactNode }) {
  const { info } = useStore();
  const { status: authStatus, refresh } = useAuth();
  const { status, portal, expired } = useSignedInPortal();

  if (authStatus === 'error') {
    return (
      <Alert variant="danger" title="Your session could not be checked">
        <p>Check your connection and try again.</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={refresh}>
          Try again
        </Button>
      </Alert>
    );
  }
  if (status !== 'authenticated' || portal.isPending || expired) return <AccountSkeleton />;
  if (portal.isError) {
    return (
      <Card>
        <ErrorState
          subject="your account"
          error={portal.error}
          onRetry={() => void portal.refetch()}
          retrying={portal.isFetching}
        />
      </Card>
    );
  }

  const session = portal.data;
  const heading = (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-2xl font-semibold tracking-tight">Your account</p>
        <p className="text-sm text-muted-foreground">
          With {info.name}, signed in as <span className="break-all">{session.user.email}</span>
        </p>
      </div>
    </div>
  );

  if (!session.customer) {
    return (
      <>
        {heading}
        <Card>
          <CardContent className="flex flex-col gap-4 pt-5">
            {session.join === 'VERIFY_EMAIL' ? (
              <VerifyEmailPrompt session={session} />
            ) : (
              <JoinForm />
            )}
          </CardContent>
        </Card>
        <div>
          <StoreSignOutButton />
        </div>
      </>
    );
  }

  return (
    <PortalContext.Provider value={{ session, customer: session.customer }}>
      {heading}
      <AccountNav />
      {!session.user.emailVerified && <VerifyEmailPrompt session={session} />}
      {session.customer.blocked && (
        <Alert variant="danger" title="This account cannot make new bookings">
          {session.cannotBookReason ?? `Contact ${info.name} for help.`}
        </Alert>
      )}
      {children}
    </PortalContext.Provider>
  );
}
