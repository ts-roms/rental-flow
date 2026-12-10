'use client';

import { Button } from '@rentflow/ui';
import { Menu } from 'lucide-react';
import type { ReactNode } from 'react';
import { BrandMark } from '@/components/brand';
import { ThemeToggle } from '@/components/theme-toggle';

interface TopBarProps {
  /** The search field, when the area has one. Shown from tablet width up. */
  search?: ReactNode;
  /** What the bar ends with: the business chip, or the area's name. */
  lead: ReactNode;
  /** Links shown before the tools. */
  actions?: ReactNode;
  /** Controls shown at every screen width, before the theme toggle. */
  tools?: ReactNode;
  menuOpen: boolean;
  menuId: string;
  onOpenMenu: () => void;
}

export function TopBar({
  search,
  lead,
  actions,
  tools,
  menuOpen,
  menuId,
  onOpenMenu,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-border bg-card/85 px-3 backdrop-blur-md supports-[backdrop-filter]:bg-card/70 sm:gap-3 sm:px-6">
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
        <div className="hidden min-w-0 flex-1 md:block md:max-w-md xl:max-w-xl">{search}</div>
      )}

      <div className="ml-auto flex min-w-0 items-center gap-1.5 sm:gap-2.5">
        {actions && <div className="hidden xl:block">{actions}</div>}
        {tools}
        {lead}
        <ThemeToggle />
      </div>
    </header>
  );
}
