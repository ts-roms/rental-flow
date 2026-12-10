'use client';

import type { AuthContext } from '@rentflow/types';
import { cn, Spinner } from '@rentflow/ui';
import { Building2, Check, ChevronDown, LogOut, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { Avatar } from '@/components/avatar';
import { useSignOut } from '@/components/sign-out-button';
import { activeMemberships, useSwitchTenant } from './tenant-switcher';
import { useMenuButton } from './use-menu-button';

export interface AccountLink {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const MENU_ITEM_CLASSES =
  'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-foreground outline-none transition-colors hover:bg-muted focus-visible:bg-muted disabled:pointer-events-none disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground';

export const MENU_PANEL_CLASSES =
  'absolute z-40 w-64 rounded-xl border border-border bg-card p-1.5 text-card-foreground shadow-raised';

export function displayNameOf(session: AuthContext): string {
  return `${session.user.firstName} ${session.user.lastName}`.trim() || session.user.email;
}

/** The businesses the person can work in, as the items of a menu. Choosing one moves the session. */
export function BusinessChoices({
  session,
  onChosen,
}: {
  session: AuthContext;
  /** Called as soon as one is chosen, to close the menu. */
  onChosen: () => void;
}) {
  const switchTenant = useSwitchTenant();
  return (
    <div role="group" aria-label="Switch business">
      <div
        aria-hidden="true"
        className="px-2.5 pb-1 pt-0.5 text-xs font-semibold text-muted-foreground"
      >
        Switch business
      </div>
      {activeMemberships(session).map((membership) => {
        const current = membership.tenantId === session.tenant?.id;
        return (
          <button
            key={membership.tenantId}
            type="button"
            role="menuitemradio"
            aria-checked={current}
            tabIndex={-1}
            disabled={switchTenant.isPending}
            onClick={() => {
              onChosen();
              if (!current) switchTenant.mutate(membership.tenantId);
            }}
            className={MENU_ITEM_CLASSES}
          >
            <Building2 aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{membership.tenantName}</span>
            {current && <Check aria-hidden="true" className="text-primary!" />}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The signed-in person's avatar, name and role, opening a menu of their own
 * pages, the businesses they can switch between, and sign-out. Drawn compact
 * for the top bar, or as a full row for the foot of the navigation column,
 * where the menu opens upwards.
 */
export function AccountMenu({
  session,
  role,
  links,
  switchBusiness = false,
  placement = 'bar',
  className,
}: {
  session: AuthContext;
  /** What the person is here, such as their roles in the business. */
  role: string;
  links: readonly AccountLink[];
  /** Lists the businesses the person belongs to, to move the session to another. */
  switchBusiness?: boolean;
  /** `rail` is the folded navigation column: the avatar alone, the menu opening beside it. */
  placement?: 'bar' | 'sidebar' | 'rail';
  className?: string;
}) {
  const menu = useMenuButton();
  const logout = useSignOut();
  const name = displayNameOf(session);
  const inSidebar = placement !== 'bar';
  const rail = placement === 'rail';

  return (
    <div ref={menu.containerRef} className={cn('relative', className)}>
      <button
        {...menu.buttonProps}
        aria-label={`${name}, account menu`}
        title={rail ? name : undefined}
        className={
          rail
            ? 'flex w-full justify-center rounded-xl p-1 transition-colors hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-foreground/70'
            : inSidebar
              ? 'flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-foreground/70'
              : 'flex h-10 items-center gap-2 rounded-xl p-0.5 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:pr-1.5'
        }
      >
        <Avatar
          name={name}
          className={inSidebar ? 'size-10 bg-white/10 text-sm text-sidebar-foreground' : undefined}
        />
        {rail ? null : inSidebar ? (
          <span className="flex min-w-0 flex-1 flex-col leading-tight">
            <span className="truncate text-sm font-semibold">{name}</span>
            <span className="truncate text-xs text-sidebar-muted">{role}</span>
          </span>
        ) : (
          <span className="hidden min-w-0 flex-col text-left leading-tight md:flex">
            <span className="max-w-40 truncate text-sm font-semibold">{name}</span>
            <span className="max-w-40 truncate text-xs text-muted-foreground">{role}</span>
          </span>
        )}
        {!rail && (
          <ChevronDown
            aria-hidden="true"
            className={cn(
              'size-4 shrink-0 transition-transform',
              inSidebar ? 'text-sidebar-muted' : 'hidden text-muted-foreground sm:block',
              menu.open && 'rotate-180',
            )}
          />
        )}
      </button>

      {menu.open && (
        <div
          className={cn(
            MENU_PANEL_CLASSES,
            rail
              ? 'bottom-0 left-[calc(100%+0.75rem)]'
              : inSidebar
                ? 'bottom-[calc(100%+0.5rem)] left-0'
                : 'right-0 top-[calc(100%+0.5rem)]',
          )}
        >
          <div className="flex items-center gap-3 px-2.5 py-2">
            <Avatar name={name} />
            <div className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-sm font-semibold">{name}</span>
              <span className="truncate text-xs text-muted-foreground" title={session.user.email}>
                {session.user.email}
              </span>
              {session.tenant && !switchBusiness && (
                <span className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  <Building2 aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="truncate">{session.tenant.name}</span>
                </span>
              )}
            </div>
          </div>
          <div className="my-1.5 h-px bg-border" />
          <div {...menu.menuProps}>
            {switchBusiness && (
              <>
                <BusinessChoices session={session} onChosen={() => menu.close(true)} />
                <div role="separator" className="my-1.5 h-px bg-border" />
              </>
            )}
            {links.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                role="menuitem"
                tabIndex={-1}
                // A link to the page already open would not navigate, so close here too.
                onClick={() => menu.close(false)}
                className={MENU_ITEM_CLASSES}
              >
                <Icon aria-hidden="true" />
                {label}
              </Link>
            ))}
            <div role="separator" className="my-1.5 h-px bg-border" />
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => logout.mutate()}
              disabled={logout.isPending || logout.isSuccess}
              className={MENU_ITEM_CLASSES}
            >
              {logout.isPending ? <Spinner /> : <LogOut aria-hidden="true" />}
              Logout
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
