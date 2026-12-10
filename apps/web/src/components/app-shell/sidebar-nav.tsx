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
}

/** The sidebar's links, under their section headings. Drawn for the dark navigation column. */
export function SidebarNav({ items, home, id, onNavigate }: SidebarNavProps) {
  const pathname = usePathname();
  const headingPrefix = useId();
  const groups = groupNavItems(items);

  return (
    <nav id={id} aria-label="Main" className="flex flex-col gap-4">
      {groups.map((group, index) => {
        const headingId = `${headingPrefix}-${index}`;
        return (
          <div key={group.section ?? 'lead'} className="flex flex-col gap-1">
            {group.section && (
              <h2
                id={headingId}
                className="px-3 pb-0.5 text-[0.6875rem] font-semibold uppercase tracking-wider text-sidebar-muted/80"
              >
                {group.section}
              </h2>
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
                      className={cn(
                        'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-foreground/70',
                        active
                          ? 'bg-sidebar-accent text-sidebar-foreground shadow-sm'
                          : 'text-sidebar-muted hover:bg-white/5 hover:text-sidebar-foreground',
                      )}
                    >
                      <item.icon
                        aria-hidden="true"
                        className={cn('size-4.5 shrink-0', active ? 'opacity-100' : 'opacity-80')}
                      />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.badge !== undefined && item.badge > 0 && (
                        <span className="rounded-full bg-sidebar-foreground px-1.5 py-0.5 text-xs font-semibold leading-none text-sidebar tabular-nums">
                          {item.badge > 99 ? '99+' : item.badge}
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
