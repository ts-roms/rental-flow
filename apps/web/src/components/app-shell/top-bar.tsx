'use client';

import { Button } from '@rentflow/ui';
import { Menu } from 'lucide-react';
import type { ReactNode } from 'react';
import { BrandMark } from '@/components/brand';
import { ThemeToggle } from '@/components/theme-toggle';

interface TopBarProps {
  /** The search field, when the area has one. Shown from tablet width up. */
  search?: ReactNode;
  /** Links shown before the tools. */
  actions?: ReactNode;
  /** The width from which the bar has room for the links. */
  actionsFrom?: 'lg' | 'xl';
  /** Controls shown at every screen width, before the theme toggle. */
  tools?: ReactNode;
  /** Where the session is working, such as the business and its branches. */
  context?: ReactNode;
  /** The account menu, at the far right where the navigation column is not on screen. */
  account: ReactNode;
  menuOpen: boolean;
  menuId: string;
  onOpenMenu: () => void;
}

export function TopBar({
  search,
  actions,
  actionsFrom = 'xl',
  tools,
  context,
  account,
  menuOpen,
  menuId,
  onOpenMenu,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 flex h-[4.5rem] items-center gap-2 border-b border-border bg-card/85 px-3 backdrop-blur-md supports-[backdrop-filter]:bg-card/70 sm:gap-3 sm:px-6 lg:pl-9 lg:pr-7">
      <Button
        variant="ghost"
        size="icon"
        className="lg:hidden"
        aria-label="Open menu"
        aria-expanded={menuOpen}
        aria-controls={menuId}
        aria-haspopup="dialog"
        onClick={onOpenMenu}
      >
        <Menu aria-hidden="true" />
      </Button>
      <BrandMark className="size-8 text-base lg:hidden" />

      {search && (
        <div className="hidden min-w-0 flex-1 md:block md:max-w-md xl:max-w-2xl">{search}</div>
      )}

      <div className="ml-auto flex min-w-0 items-center gap-1.5 sm:gap-2.5">
        {actions && (
          <div className={actionsFrom === 'lg' ? 'hidden lg:block' : 'hidden xl:block'}>
            {actions}
          </div>
        )}
        {tools}
        {context}
        <ThemeToggle />
        {/* From laptop width up the account sits at the foot of the navigation column. */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 lg:hidden">
          <span aria-hidden="true" className="hidden h-7 w-px bg-border sm:block" />
          {account}
        </div>
      </div>
    </header>
  );
}
