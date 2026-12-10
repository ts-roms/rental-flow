'use client';

import { cn } from '@rentflow/ui';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { isActive, type NavItem } from './nav-items';

interface SidebarNavProps {
  items: readonly NavItem[];
  /** The area's landing page. */
  home: string;
  id?: string;
  onNavigate?: () => void;
}

export function SidebarNav({ items, home, id, onNavigate }: SidebarNavProps) {
  const pathname = usePathname();

  return (
    <nav id={id} aria-label="Main">
      <ul className="flex flex-col gap-1">
        {items.map((item) => {
          const active = isActive(item, pathname, home);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                onClick={onNavigate}
                className={cn(
                  'flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active
                    ? 'bg-primary/10 text-primary'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <item.icon aria-hidden="true" className="size-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="rounded-full bg-primary px-1.5 py-0.5 text-xs font-semibold leading-none text-primary-foreground tabular-nums">
                    {item.badge > 99 ? '99+' : item.badge}
                    <span className="sr-only"> waiting</span>
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
