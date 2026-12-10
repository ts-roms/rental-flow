'use client';

import { ApiError } from '@rentflow/sdk';
import type { PortalProfile, PortalSession } from '@rentflow/types';
import { Alert, Button, Card, CardContent, Skeleton } from '@rentflow/ui';
import {
  Bell,
  CalendarDays,
  LayoutDashboard,
  MessageCircleQuestion,
  UserRound,
} from 'lucide-react';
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
import { initialsOf } from './store-ui';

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
  { path: '/account', label: 'Overview', exact: true, icon: LayoutDashboard },
  { path: '/account/bookings', label: 'Bookings', exact: false, icon: CalendarDays },
  { path: '/account/requests', label: 'Requests', exact: false, icon: MessageCircleQuestion },
  { path: NOTIFICATIONS_PATH, label: 'Notifications', exact: false, icon: Bell },
  { path: '/account/profile', label: 'Profile', exact: false, icon: UserRound },
] as const;

function AccountNav() {
  const { href, inner } = useStore();
  const current = inner(usePathname());
  const unread = usePortalUnread().data?.unread ?? 0;
  return (
    // A row that scrolls within itself on a phone; a column beside the page on a wide screen.
    <nav
      aria-label="Account"
      className="-mx-4 min-w-0 overflow-x-auto px-4 pb-1 scrollbar-thin sm:-mx-6 sm:px-6 lg:sticky lg:top-24 lg:mx-0 lg:overflow-visible lg:rounded-2xl lg:border lg:border-border lg:bg-card lg:p-3 lg:shadow-card"
    >
      <ul className="flex min-w-max gap-1.5 lg:min-w-0 lg:flex-col lg:gap-0.5">
        {NAV.map((item) => {
          const active = item.exact
            ? current === item.path
            : current === item.path || current.startsWith(`${item.path}/`);
          const Icon = item.icon;
          return (
            <li key={item.path}>
              <Link
                href={href(item.path)}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center gap-2.5 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:rounded-lg lg:border-transparent lg:px-3 lg:py-2.5 ${
                  active
                    ? 'border-transparent bg-secondary font-semibold text-secondary-foreground'
                    : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground lg:bg-transparent'
                }`}
              >
                <Icon aria-hidden="true" className="size-4 shrink-0" />
                <span className="lg:flex-1">{item.label}</span>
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
      <div className="mt-3 hidden border-t border-border px-1 pt-3 lg:block">
        <StoreSignOutButton />
      </div>
    </nav>
  );
}

function AccountSkeleton() {
  return (
    <div role="status" aria-label="Loading your account" className="flex flex-col gap-6">
      <Skeleton className="h-20 w-full rounded-2xl" />
      <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
        <Skeleton className="h-10 w-full rounded-2xl lg:h-64" />
        <div className="flex flex-col gap-4">
          <Skeleton className="h-9 w-56" />
          <Skeleton className="h-40 w-full rounded-2xl" />
        </div>
      </div>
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
  const who = session.customer
    ? `${session.customer.firstName} ${session.customer.lastName}`
    : session.user.email;
  const heading = (
    <div className="flex items-center gap-4 rounded-2xl border border-border bg-card p-4 shadow-card sm:p-5">
      <span
        aria-hidden="true"
        className="flex size-12 shrink-0 items-center justify-center rounded-full bg-secondary text-base font-bold text-secondary-foreground"
      >
        {initialsOf(who)}
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-xl font-bold tracking-tight">Your account</p>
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
        <Card className="rounded-2xl">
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
      <div className="grid items-start gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
        <AccountNav />
        <div className="flex min-w-0 flex-col gap-6">
          {!session.user.emailVerified && <VerifyEmailPrompt session={session} />}
          {session.customer.blocked && (
            <Alert variant="danger" title="This account cannot make new bookings">
              {session.cannotBookReason ?? `Contact ${info.name} for help.`}
            </Alert>
          )}
          {children}
        </div>
      </div>
    </PortalContext.Provider>
  );
}
