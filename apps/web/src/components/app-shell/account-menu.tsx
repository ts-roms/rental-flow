'use client';

import type { AuthContext } from '@rentflow/types';
import { cn, Spinner } from '@rentflow/ui';
import { Building2, Check, ChevronDown, LogOut, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Avatar } from '@/components/avatar';
import { useSignOut } from '@/components/sign-out-button';
import { activeMemberships, useSwitchTenant } from './tenant-switcher';

export interface AccountLink {
  href: string;
  label: string;
  icon: LucideIcon;
}

const ITEM_CLASSES =
  'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-foreground outline-none transition-colors hover:bg-muted focus-visible:bg-muted disabled:pointer-events-none disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground';

function itemsOf(menu: HTMLElement | null): HTMLElement[] {
  return Array.from(
    menu?.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]') ?? [],
  );
}

export function displayNameOf(session: AuthContext): string {
  return `${session.user.firstName} ${session.user.lastName}`.trim() || session.user.email;
}

/**
 * The signed-in person's avatar and name at the top right, opening a menu of
 * their own pages, the businesses they can switch between, and sign-out. Follows the menu button pattern: arrow keys
 * move between items, Escape closes and returns to the button.
 */
export function AccountMenu({
  session,
  role,
  links,
  switchBusiness = false,
}: {
  session: AuthContext;
  /** What the person is here, such as their roles in the business. */
  role: string;
  links: readonly AccountLink[];
  /** Lists the businesses the person belongs to, to move the session to another. */
  switchBusiness?: boolean;
}) {
  const pathname = usePathname();
  const buttonId = useId();
  const menuId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // Remembering the page the menu was opened on closes it when a link navigates away.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const focusOnOpen = useRef<'first' | 'last'>('first');
  const logout = useSignOut();
  const switchTenant = useSwitchTenant();
  const name = displayNameOf(session);

  useEffect(() => {
    if (!open) return;
    const list = itemsOf(menuRef.current);
    (focusOnOpen.current === 'last' ? list[list.length - 1] : list[0])?.focus();

    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpenOn(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const openMenu = (focus: 'first' | 'last') => {
    focusOnOpen.current = focus;
    setOpenOn(pathname);
  };

  const close = (returnFocus: boolean) => {
    setOpenOn(null);
    if (returnFocus) buttonRef.current?.focus();
  };

  const onButtonKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openMenu(event.key === 'ArrowDown' ? 'first' : 'last');
    }
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const list = itemsOf(menuRef.current);
    const index = list.indexOf(document.activeElement as HTMLElement);
    const move = (next: number) => {
      event.preventDefault();
      list[(next + list.length) % list.length]?.focus();
    };
    switch (event.key) {
      case 'ArrowDown':
        return move(index + 1);
      case 'ArrowUp':
        return move(index - 1);
      case 'Home':
        return move(0);
      case 'End':
        return move(list.length - 1);
      case 'Escape':
        event.preventDefault();
        return close(true);
      case 'Tab':
        // Focus moves on to the next control on the page; the menu gets out of the way.
        return close(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        id={buttonId}
        type="button"
        aria-label={`${name}, account menu`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? close(false) : openMenu('first'))}
        onKeyDown={onButtonKeyDown}
        className="flex h-10 items-center gap-2 rounded-xl p-0.5 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:pr-1.5"
      >
        <Avatar name={name} />
        <span className="hidden min-w-0 flex-col text-left leading-tight lg:flex">
          <span className="max-w-40 truncate text-sm font-semibold">{name}</span>
          <span className="max-w-40 truncate text-xs text-muted-foreground">{role}</span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'hidden size-4 text-muted-foreground transition-transform sm:block',
            open && 'rotate-180',
          )}
        />
      </button>

      {open && (
        <div className="absolute right-0 top-[calc(100%+0.5rem)] z-40 w-64 rounded-xl border border-border bg-card p-1.5 text-card-foreground shadow-raised">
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
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-labelledby={buttonId}
            onKeyDown={onMenuKeyDown}
          >
            {switchBusiness && (
              <>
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
                          close(true);
                          if (!current) switchTenant.mutate(membership.tenantId);
                        }}
                        className={ITEM_CLASSES}
                      >
                        <Building2 aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate">{membership.tenantName}</span>
                        {current && <Check aria-hidden="true" className="text-primary!" />}
                      </button>
                    );
                  })}
                </div>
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
                onClick={() => setOpenOn(null)}
                className={ITEM_CLASSES}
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
              className={ITEM_CLASSES}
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
