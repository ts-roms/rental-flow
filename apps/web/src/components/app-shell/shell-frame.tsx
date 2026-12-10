'use client';

import type { AuthContext } from '@rentflow/types';
import { Button } from '@rentflow/ui';
import { X } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Brand } from '@/components/brand';
import { AccountMenu, type AccountLink } from './account-menu';
import type { NavItem } from './nav-items';
import { SidebarNav } from './sidebar-nav';
import { TopBar } from './top-bar';

interface ShellFrameProps {
  session: AuthContext;
  /** The line under the product name, saying which area this is. */
  area: string;
  navItems: readonly NavItem[];
  /** The area's landing page. */
  home: string;
  /** The search field, when the area has one. */
  search?: ReactNode;
  /** Links for the top bar; repeated in the navigation column where the bar has no room. */
  actions?: ReactNode;
  /** Controls for the top bar that stay visible at every screen width. */
  tools?: ReactNode;
  /** The signed-in person's own pages, listed in the account menu above "Logout". */
  accountLinks: readonly AccountLink[];
  /** Lists the person's businesses in the account menu to switch between them. */
  switchBusiness?: boolean;
  children: ReactNode;
}

/** The navigation column: drawn in the sidebar on wide screens and in the menu on narrow ones. */
function NavColumn({
  area,
  navItems,
  home,
  actions,
  top,
  search,
  navId,
  onNavigate,
  actionsClassName,
}: {
  area: string;
  navItems: readonly NavItem[];
  home: string;
  actions?: ReactNode;
  top?: ReactNode;
  search?: ReactNode;
  navId?: string;
  onNavigate?: () => void;
  actionsClassName?: string;
}) {
  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-16 shrink-0 items-center gap-2 px-5">
        <Brand subtitle={area} className="flex-1" />
        {top}
      </div>
      {search && <div className="px-3 pb-2 md:hidden">{search}</div>}
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-3 pb-4 pt-2">
        <SidebarNav id={navId} items={navItems} home={home} onNavigate={onNavigate} />
      </div>
      {actions && (
        <div
          className={`border-t border-sidebar-border px-5 py-3 text-sm [&_a]:text-sidebar-foreground ${actionsClassName ?? ''}`}
        >
          {actions}
        </div>
      )}
    </div>
  );
}

/** The menu on narrow screens: the navigation column in a modal panel from the left. */
function MenuDrawer({
  id,
  open,
  onClose,
  children,
}: {
  id: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    // showModal traps focus, makes the page behind inert, and restores focus on close.
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      id={id}
      aria-label="Menu"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      className="m-0 h-dvh max-h-dvh w-72 max-w-[85vw] border-0 bg-sidebar p-0 shadow-raised backdrop:bg-slate-950/55 backdrop:backdrop-blur-[2px] lg:hidden"
    >
      {open && children}
    </dialog>
  );
}

/** The sidebar, top bar, and content column shared by the business app and platform administration. */
export function ShellFrame({
  session,
  area,
  navItems,
  home,
  search,
  actions,
  tools,
  accountLinks,
  switchBusiness = false,
  children,
}: ShellFrameProps) {
  const pathname = usePathname();
  const menuId = useId();
  // Remembering which page the menu was opened on closes it on any navigation.
  const [menuOpenOn, setMenuOpenOn] = useState<string | null>(null);
  const menuOpen = menuOpenOn === pathname;
  const role = session.tenant
    ? session.roles.map((entry) => entry.name).join(', ') || 'Member'
    : session.user.isPlatformAdmin
      ? 'Platform administrator'
      : 'No business';

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 lg:block">
        <NavColumn
          area={area}
          navItems={navItems}
          home={home}
          actions={actions}
          actionsClassName="xl:hidden"
        />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          search={search}
          actions={actions}
          tools={tools}
          account={
            <AccountMenu
              session={session}
              role={role}
              links={accountLinks}
              switchBusiness={switchBusiness}
            />
          }
          menuOpen={menuOpen}
          menuId={menuId}
          onOpenMenu={() => setMenuOpenOn(pathname)}
        />
        <main className="flex w-full min-w-0 flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>

      <MenuDrawer id={menuId} open={menuOpen} onClose={() => setMenuOpenOn(null)}>
        <NavColumn
          area={area}
          navItems={navItems}
          home={home}
          actions={actions}
          onNavigate={() => setMenuOpenOn(null)}
          // The top bar has no room for the search below tablet width.
          search={search}
          top={
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close menu"
              className="text-sidebar-muted hover:bg-white/5 hover:text-sidebar-foreground focus-visible:ring-sidebar-foreground/70 focus-visible:ring-offset-0"
              onClick={() => setMenuOpenOn(null)}
            >
              <X aria-hidden="true" />
            </Button>
          }
        />
      </MenuDrawer>
    </div>
  );
}
