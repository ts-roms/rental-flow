'use client';

import { Button, Card, EmptyState } from '@rentflow/ui';
import { LifeBuoy, Settings, ShieldAlert, UserRound } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { SessionGate } from '@/components/app-shell/session-gate';
import { ShellFrame } from '@/components/app-shell/shell-frame';
import { activeMemberships } from '@/components/app-shell/tenant-switcher';
import { SignOutButton } from '@/components/sign-out-button';
import { TextLink } from '@/components/text-link';
import { APP_HOME } from '@/lib/navigation';
import type { AccountLink } from '@/components/app-shell/account-menu';
import { LicenceBanner } from '@/components/licence/licence-banner';
import { adminHome, adminNavItems } from './admin-nav-items';

const ACCOUNT_LINKS: readonly AccountLink[] = [
  { href: '/admin/profile', label: 'My Profile', icon: UserRound },
  { href: '/admin/settings', label: 'Settings', icon: Settings },
  { href: '/admin/help', label: 'Help Center', icon: LifeBuoy },
];

export function AdminShell({ children }: { children: ReactNode }) {
  return (
    <SessionGate>
      {(session) => {
        if (!session.user.isPlatformAdmin) {
          return (
            <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 px-4 py-10">
              <Card>
                <EmptyState
                  icon={<ShieldAlert />}
                  title="You do not have access to platform administration"
                  description="This area is for RentFlow platform administrators."
                  action={
                    <div className="flex flex-wrap justify-center gap-2">
                      <Button asChild>
                        <Link href={APP_HOME}>Go to the business app</Link>
                      </Button>
                      <SignOutButton />
                    </div>
                  }
                />
              </Card>
            </main>
          );
        }
        const { mode } = session.deployment;
        return (
          <ShellFrame
            session={session}
            area={mode === 'onprem' ? 'Installation administration' : 'Platform administration'}
            navItems={adminNavItems(mode)}
            home={adminHome(mode)}
            // Platform settings are the hosted service's billing rules.
            accountLinks={
              mode === 'onprem'
                ? ACCOUNT_LINKS.filter((link) => link.href !== '/admin/settings')
                : ACCOUNT_LINKS
            }
            actions={
              activeMemberships(session).length > 0 && (
                <TextLink href={APP_HOME} className="text-sm">
                  Open business app
                </TextLink>
              )
            }
          >
            {mode === 'onprem' && <LicenceBanner />}
            {children}
          </ShellFrame>
        );
      }}
    </SessionGate>
  );
}
