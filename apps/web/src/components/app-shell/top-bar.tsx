'use client';

import type { AuthContext } from '@rentflow/types';
import { Button } from '@rentflow/ui';
import { Menu, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { SignOutButton } from '@/components/sign-out-button';
import { ThemeToggle } from '@/components/theme-toggle';

interface TopBarProps {
  session: AuthContext;
  /** What the bar leads with: the business, its switcher, or the area's name. */
  lead: ReactNode;
  /** Links shown before the theme toggle. */
  actions?: ReactNode;
  /** Controls shown at every screen width, before the theme toggle. */
  tools?: ReactNode;
  menuOpen: boolean;
  menuId: string;
  onToggleMenu: () => void;
}

export function TopBar({
  session,
  lead,
  actions,
  tools,
  menuOpen,
  menuId,
  onToggleMenu,
}: TopBarProps) {
  const { user } = session;

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-background px-3 sm:px-5">
      <Button
        variant="ghost"
        size="icon"
        className="lg:hidden"
        aria-label={menuOpen ? 'Close menu' : 'Open menu'}
        aria-expanded={menuOpen}
        aria-controls={menuId}
        onClick={onToggleMenu}
      >
        {menuOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
      </Button>

      {lead}

      <div className="ml-auto flex items-center gap-1 sm:gap-3">
        {actions && <div className="hidden sm:block">{actions}</div>}
        {tools}
        <ThemeToggle />
        <div className="hidden min-w-0 flex-col text-right leading-tight md:flex">
          <span className="truncate text-sm font-medium">
            {user.firstName} {user.lastName}
          </span>
          <span className="truncate text-xs text-muted-foreground">{user.email}</span>
        </div>
        <SignOutButton />
      </div>
    </header>
  );
}
