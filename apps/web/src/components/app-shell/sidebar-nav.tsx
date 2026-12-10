'use client';

import { cn } from '@rentflow/ui';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useId } from 'react';
import { groupNavItems, isActive, type NavItem } from './nav-items';

interface SidebarNavProps {
  items: readonly NavItem[];
  /** The area's landing page. */
  home: string;
  id?: string;
  onNavigate?: () => void;
  /** Draws only the icons, for the folded navigation column. Every link keeps its name. */
  collapsed?: boolean;
}

/** The sidebar's links, under their section headings. Drawn for the dark navigation column. */
export function SidebarNav({ items, home, id, onNavigate, collapsed = false }: SidebarNavProps) {
  const pathname = usePathname();
  const headingPrefix = useId();
  const groups = groupNavItems(items);

  return (
    <nav
      id={id}
      aria-label="Main"
      className={cn('flex flex-col px-3', collapsed ? 'gap-2' : 'gap-4')}
    >
      {groups.map((group, index) => {
        const headingId = `${headingPrefix}-${index}`;
        return (
          <div key={group.section ?? 'lead'} className="flex flex-col gap-1">
            {group.section && (
              <h2
                id={headingId}
                className={
                  collapsed
                    ? 'sr-only'
                    : 'px-3 pb-0.5 text-[0.6875rem] font-semibold uppercase tracking-wider text-sidebar-muted/70'
                }
              >
                {group.section}
              </h2>
            )}
            {group.section && collapsed && (
              <div aria-hidden="true" className="mx-2 mb-1 h-px bg-sidebar-border" />
            )}
            <ul
              aria-labelledby={group.section ? headingId : undefined}
              className="flex flex-col gap-0.5"
            >
              {group.items.map((item) => {
                const active = isActive(item, pathname, home);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      onClick={onNavigate}
                      title={collapsed ? item.label : undefined}
                      className={cn(
                        collapsed && 'justify-center px-0',
                        'relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-foreground/70',
                        active
                          ? 'bg-sidebar-accent font-semibold text-sidebar-foreground shadow-sm before:absolute before:inset-y-1.5 before:left-0 before:w-1 before:rounded-full before:bg-sidebar-marker'
                          : 'text-sidebar-muted hover:bg-white/5 hover:text-sidebar-foreground',
                      )}
                    >
                      <item.icon
                        aria-hidden="true"
                        className={cn('size-5 shrink-0', active ? 'opacity-100' : 'opacity-80')}
                      />
                      <span className={collapsed ? 'sr-only' : 'min-w-0 flex-1 truncate'}>
                        {item.label}
                      </span>
                      {item.badge !== undefined && item.badge > 0 && (
                        <span
                          className={
                            collapsed
                              ? 'absolute right-2.5 top-1.5 size-2 rounded-full bg-sidebar-foreground ring-2 ring-sidebar'
                              : 'rounded-full bg-sidebar-foreground px-1.5 py-0.5 text-xs font-semibold leading-none text-sidebar tabular-nums'
                          }
                        >
                          <span className={collapsed ? 'sr-only' : undefined}>
                            {item.badge > 99 ? '99+' : item.badge}
                          </span>
                          <span className="sr-only"> waiting</span>
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}
