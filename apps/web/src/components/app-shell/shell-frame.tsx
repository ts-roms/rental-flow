'use client';

import type { AuthContext } from '@rentflow/types';
import { usePathname } from 'next/navigation';
import { useId, useState, type ReactNode } from 'react';
import type { NavItem } from './nav-items';
import { SidebarNav } from './sidebar-nav';
import { TopBar } from './top-bar';

interface ShellFrameProps {
  session: AuthContext;
  /** The name shown at the top of the sidebar. */
  brand: string;
  navItems: readonly NavItem[];
  /** The area's landing page. */
  home: string;
  /** What the top bar leads with. */
  lead: ReactNode;
  /** Links for the top bar; repeated in the menu on small screens. */
  actions?: ReactNode;
  /** Controls for the top bar that stay visible at every screen width. */
  tools?: ReactNode;
  children: ReactNode;
}

/** The sidebar, top bar, and content column shared by the business app and platform administration. */
export function ShellFrame({
  session,
  brand,
  navItems,
  home,
  lead,
  actions,
  tools,
  children,
}: ShellFrameProps) {
  const pathname = usePathname();
  const menuId = useId();
  // Remembering which page the menu was opened on closes it on any navigation.
  const [menuOpenOn, setMenuOpenOn] = useState<string | null>(null);
  const menuOpen = menuOpenOn === pathname;

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-5 border-r border-border bg-card px-3 py-4 lg:flex">
        <span className="px-3 text-lg font-semibold tracking-tight">{brand}</span>
        <SidebarNav items={navItems} home={home} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          session={session}
          lead={lead}
          actions={actions}
          tools={tools}
          menuOpen={menuOpen}
          menuId={menuId}
          onToggleMenu={() => setMenuOpenOn(menuOpen ? null : pathname)}
        />
        {menuOpen && (
          <div className="border-b border-border bg-card px-3 py-3 lg:hidden">
            <SidebarNav
              id={menuId}
              items={navItems}
              home={home}
              onNavigate={() => setMenuOpenOn(null)}
            />
            {actions && (
              <div className="mt-3 border-t border-border px-3 pt-3 sm:hidden">{actions}</div>
            )}
            {/* The top bar has no room for the account on small screens. */}
            <p className="mt-3 border-t border-border px-3 pt-3 text-xs text-muted-foreground md:hidden">
              Signed in as{' '}
              <span className="font-medium text-foreground">
                {session.user.firstName} {session.user.lastName}
              </span>{' '}
              <span className="break-all">({session.user.email})</span>
            </p>
          </div>
        )}
        <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}
