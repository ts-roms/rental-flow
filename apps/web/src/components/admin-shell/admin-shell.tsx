'use client';

import { Button, Card, EmptyState } from '@rentflow/ui';
import { ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { SessionGate } from '@/components/app-shell/session-gate';
import { ShellFrame } from '@/components/app-shell/shell-frame';
import { activeMemberships } from '@/components/app-shell/tenant-switcher';
import { SignOutButton } from '@/components/sign-out-button';
import { TextLink } from '@/components/text-link';
import { ADMIN_HOME, APP_HOME } from '@/lib/navigation';
import { ADMIN_NAV_ITEMS } from './admin-nav-items';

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
        return (
          <ShellFrame
            session={session}
            area="Platform administration"
            navItems={ADMIN_NAV_ITEMS}
            home={ADMIN_HOME}
            lead={
              <span className="hidden h-10 items-center rounded-xl border border-border bg-card px-3 text-sm font-semibold shadow-xs sm:flex">
                RentFlow Platform
              </span>
            }
            actions={
              activeMemberships(session).length > 0 && (
                <TextLink href={APP_HOME} className="text-sm">
                  Open business app
                </TextLink>
              )
            }
          >
            {children}
          </ShellFrame>
        );
      }}
    </SessionGate>
  );
}
