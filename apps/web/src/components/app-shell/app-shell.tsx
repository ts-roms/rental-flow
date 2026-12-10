'use client';

import type { AuthContext } from '@rentflow/types';
import { Card, EmptyState } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { Building2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ADMIN_HOME, APP_HOME } from '@/lib/navigation';
import { queryKeys } from '@/lib/query-keys';
import { BlockedBusiness, blockedReason } from './blocked-business';
import { NAV_ITEMS, REQUESTS_HREF, visibleNavItems, type NavItem } from './nav-items';
import { canSearch, GlobalSearch } from './global-search';
import { NotificationBell } from './notification-bell';
import { SessionGate, ShellSkeleton } from './session-gate';
import { ShellFrame } from './shell-frame';
import { SubscriptionBanner } from './subscription-banner';
import { activeMemberships, BusinessChip } from './tenant-switcher';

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
  return visibleNavItems(NAV_ITEMS, session).map((item) =>
    item.href === REQUESTS_HREF && open ? { ...item, badge: open } : item,
  );
}

function BusinessApp({ session, children }: { session: AuthContext; children: ReactNode }) {
  const router = useRouter();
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
    <ShellFrame
      session={session}
      area="Rental management"
      navItems={navItems}
      home={APP_HOME}
      lead={<BusinessChip session={session} canSwitch={hasChoice} />}
      search={session.tenant && canSearch(can) ? <GlobalSearch /> : undefined}
      actions={
        session.user.isPlatformAdmin && (
          <TextLink href={ADMIN_HOME} className="text-sm">
            Platform administration
          </TextLink>
        )
      }
      // Messages belong to a person's work in one business.
      tools={session.tenant && session.permissions.includes('tenant.read') && <NotificationBell />}
    >
      {session.tenant ? (
        <>
          <SubscriptionBanner />
          {children}
        </>
      ) : (
        <Card>
          <EmptyState
            icon={<Building2 />}
            title="No business is selected for this account"
            description={
              choices.length > 0
                ? 'Choose a business from the list at the top right of the page.'
                : 'This area is for people who work at a rental business. If you rent from a business, open that business’s own booking page and sign in there to see your bookings. To work here, ask a business owner to invite you.'
            }
          />
        </Card>
      )}
    </ShellFrame>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <SessionGate>
      {(session) => <BusinessApp session={session}>{children}</BusinessApp>}
    </SessionGate>
  );
}
