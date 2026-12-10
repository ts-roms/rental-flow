'use client';

import type { AuthContext } from '@rentflow/types';
import { Button, cn, Spinner } from '@rentflow/ui';
import { LogOut, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Brand, BrandMark } from '@/components/brand';
import { useSignOut } from '@/components/sign-out-button';
import { setSidebarCollapsed, sidebarCollapsed, subscribeToSidebar } from '@/lib/sidebar';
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
  /** Says where the session is working, in the top bar: the business and its branches. */
  context?: ReactNode;
  /** A card above the account row of the navigation column. */
  promo?: ReactNode;
  /** The signed-in person's own pages, listed in the account menu above "Logout". */
  accountLinks: readonly AccountLink[];
  /** Lists the person's businesses in the account menu to switch between them. */
  switchBusiness?: boolean;
  children: ReactNode;
}

/** Ends the session from the foot of the navigation column. */
function LogoutRow({ collapsed }: { collapsed: boolean }) {
  const logout = useSignOut();
  return (
    <button
      type="button"
      title={collapsed ? 'Logout' : undefined}
      onClick={() => logout.mutate()}
      disabled={logout.isPending || logout.isSuccess}
      className={cn(
        'flex w-full items-center gap-3 rounded-lg py-2 text-left text-sm font-medium text-sidebar-muted transition-colors hover:bg-white/5 hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-foreground/70 disabled:pointer-events-none disabled:opacity-60',
        collapsed ? 'justify-center' : 'px-3',
      )}
    >
      {logout.isPending ? <Spinner /> : <LogOut aria-hidden="true" className="size-5 shrink-0" />}
      <span className={collapsed ? 'sr-only' : undefined}>Logout</span>
    </button>
  );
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
  promo,
  account,
  collapsed = false,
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
  promo?: ReactNode;
  /** The signed-in person, at the foot of the column. */
  account: ReactNode;
  /** Folded down to icons: no words, no promotion, no extra links. */
  collapsed?: boolean;
}) {
  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div
        className={cn(
          'flex h-[4.5rem] shrink-0 items-center gap-2',
          collapsed ? 'justify-center' : 'px-5',
        )}
      >
        {collapsed ? <BrandMark /> : <Brand subtitle={area} className="flex-1" />}
        {top}
      </div>
      {search && <div className="px-3 pb-2 md:hidden">{search}</div>}
      <div className="scrollbar-thin flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden pb-4 pt-2">
        <SidebarNav
          id={navId}
          items={navItems}
          home={home}
          onNavigate={onNavigate}
          collapsed={collapsed}
        />
        {promo && !collapsed && <div className="mt-auto px-3 pt-2">{promo}</div>}
      </div>
      {actions && !collapsed && (
        <div
          className={`border-t border-sidebar-border px-5 py-3 text-sm [&_a]:text-sidebar-foreground ${actionsClassName ?? ''}`}
        >
          {actions}
        </div>
      )}
      <div className="flex shrink-0 flex-col gap-0.5 border-t border-sidebar-border px-3 py-2.5">
        {account}
        <LogoutRow collapsed={collapsed} />
      </div>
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
  context,
  promo,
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

  const sidebarId = useId();
  // The shell is drawn in the browser only, once the session is known, so the saved choice
  // is read on the first render and the column never opens in the wrong state.
  const collapsed = useSyncExternalStore(subscribeToSidebar, sidebarCollapsed, () => false);
  const account = (placement: 'bar' | 'sidebar' | 'rail') => (
    <AccountMenu
      session={session}
      role={role}
      links={accountLinks}
      switchBusiness={switchBusiness}
      placement={placement}
    />
  );

  return (
    <div className="flex min-h-dvh">
      <aside
        id={sidebarId}
        className={cn(
          'sticky top-0 z-40 hidden h-dvh shrink-0 transition-[width] duration-200 ease-out motion-reduce:transition-none lg:block',
          collapsed ? 'w-[4.5rem]' : 'w-60',
        )}
      >
        <NavColumn
          area={area}
          navItems={navItems}
          home={home}
          actions={actions}
          actionsClassName="xl:hidden"
          promo={promo}
          account={account(collapsed ? 'rail' : 'sidebar')}
          collapsed={collapsed}
        />
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-controls={sidebarId}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => setSidebarCollapsed(!collapsed)}
          className="absolute -right-4 top-5 flex size-8 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-raised transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          {collapsed ? (
            <PanelLeftOpen aria-hidden="true" className="size-4" />
          ) : (
            <PanelLeftClose aria-hidden="true" className="size-4" />
          )}
        </button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          search={search}
          actions={actions}
          tools={tools}
          context={context}
          account={account('bar')}
          // The folded column has no room for the links, so the bar takes them sooner.
          actionsFrom={collapsed ? 'lg' : 'xl'}
          menuOpen={menuOpen}
          menuId={menuId}
          onOpenMenu={() => setMenuOpenOn(pathname)}
        />
        <main className="flex w-full min-w-0 flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:px-7">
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
          promo={promo}
          account={account('sidebar')}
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
