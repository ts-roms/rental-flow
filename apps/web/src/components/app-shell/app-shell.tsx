'use client';

import type { AuthContext } from '@rentflow/types';
import { Card, EmptyState } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { Building2, LifeBuoy, Settings, UserRound } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { FloatingAssistant } from '@/components/assistant/floating-assistant';
import { IdleWatcher } from '@/components/app-shell/idle-watcher';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ADMIN_HOME, APP_HOME } from '@/lib/navigation';
import { queryKeys } from '@/lib/query-keys';
import type { AccountLink } from './account-menu';
import { BlockedBusiness, blockedReason } from './blocked-business';
import { BusinessChip } from './business-chip';
import { NAV_ITEMS, REQUESTS_HREF, visibleNavItems, type NavItem } from './nav-items';
import { canSearch, GlobalSearch } from './global-search';
import { NotificationBell } from './notification-bell';
import { SessionGate, ShellSkeleton } from './session-gate';
import { ShellFrame } from './shell-frame';
import { SubscriptionBanner } from './subscription-banner';
import { activeMemberships } from './tenant-switcher';
import { BILLING_HREF, UpgradeCard } from './upgrade-card';

export const PROFILE_HREF = '/app/profile';
export const HELP_HREF = '/app/help';
const SETTINGS_HREF = '/app/settings';

/** Pages about the person rather than a business, so they open even with no business selected. */
const PERSONAL_PAGES = [PROFILE_HREF, SETTINGS_HREF, HELP_HREF, '/app/security'];

/** The account menu: the person's profile, settings (their own, and the business's when they may see them), and help. */
const ACCOUNT_LINKS: readonly AccountLink[] = [
  { href: PROFILE_HREF, label: 'My Profile', icon: UserRound },
  { href: SETTINGS_HREF, label: 'Settings', icon: Settings },
  { href: HELP_HREF, label: 'Help Center', icon: LifeBuoy },
];

/** The business's navigation, with the number of customer requests still waiting for an answer. */
function useNavItems(session: AuthContext): NavItem[] {
  const seesRequests = Boolean(session.tenant) && session.permissions.includes('bookings.read');
  const waiting = useQuery({
    queryKey: queryKeys.customerRequests.openCount,
    queryFn: ({ signal }) => api.customerRequests.openCount({ signal }),
    enabled: seesRequests,
    // Customers send requests at any time; the count follows without a reload.
    refetchInterval: 60_000,
  });
  if (!session.tenant) return [];
  const open = waiting.data?.open;
  const onPremises = session.deployment.mode === 'onprem';
  return visibleNavItems(NAV_ITEMS, session).map((item) => {
    if (item.href === REQUESTS_HREF && open) return { ...item, badge: open };
    // No subscription to bill on a self-hosted installation: the page shows
    // what the licence allows instead.
    if (item.href === BILLING_HREF && onPremises) {
      return {
        ...item,
        label: 'Licence & usage',
        description: 'What this installation is licensed for, and how much of it is used.',
      };
    }
    return item;
  });
}

function BusinessApp({ session, children }: { session: AuthContext; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { can } = useAuth();
  const navItems = useNavItems(session);
  // A platform administrator with no business of their own belongs in platform administration.
  const toAdmin = !session.tenant && session.user.isPlatformAdmin;

  useEffect(() => {
    if (toAdmin) router.replace(ADMIN_HOME);
  }, [toAdmin, router]);

  if (toAdmin) return <ShellSkeleton />;

  if (!session.tenant) {
    const blocked = blockedReason(session);
    if (blocked) return <BlockedBusiness session={session} {...blocked} />;
  }

  const choices = activeMemberships(session);
  const hasChoice = choices.length > 1 || (!session.tenant && choices.length > 0);

  return (
    <>
      <ShellFrame
        session={session}
        area="Rental management"
        navItems={navItems}
        home={APP_HOME}
        search={session.tenant && canSearch(can) ? <GlobalSearch /> : undefined}
        actions={
          session.user.isPlatformAdmin && (
            <TextLink href={ADMIN_HOME} className="text-sm">
              Platform administration
            </TextLink>
          )
        }
        // Messages belong to a person's work in one business.
        tools={
          session.tenant && session.permissions.includes('tenant.read') && <NotificationBell />
        }
        context={<BusinessChip session={session} switchBusiness={hasChoice} />}
        promo={
          session.tenant &&
          session.deployment.mode === 'cloud' &&
          can('billing.manage') && <UpgradeCard />
        }
        accountLinks={ACCOUNT_LINKS}
        switchBusiness={hasChoice}
      >
        {session.tenant || PERSONAL_PAGES.includes(pathname) ? (
          <>
            {session.tenant && <SubscriptionBanner />}
            {children}
          </>
        ) : (
          <Card>
            <EmptyState
              icon={<Building2 />}
              title="No business is selected for this account"
              description={
                choices.length > 0
                  ? 'Choose a business from your account menu at the top right of the page.'
                  : 'This area is for people who work at a rental business. If you rent from a business, open that business’s own booking page and sign in there to see your bookings. To work here, ask a business owner to invite you.'
              }
            />
          </Card>
        )}
      </ShellFrame>
      {/* Outside the page, so it stays open, with its conversation, from page to page. */}
      {session.tenant && <FloatingAssistant />}
      {/* The business's idle time-out: warns, then signs out. Changing it starts the watch again. */}
      {session.tenant && session.idleTimeoutSeconds !== null && (
        <IdleWatcher key={session.idleTimeoutSeconds} timeoutSeconds={session.idleTimeoutSeconds} />
      )}
    </>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <SessionGate>
      {(session) => <BusinessApp session={session}>{children}</BusinessApp>}
    </SessionGate>
  );
}
