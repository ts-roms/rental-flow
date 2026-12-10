import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { APP_HOME } from '@/lib/navigation';

export interface Crumb {
  href: string;
  label: string;
}

const APP_ROOT: Crumb = { href: APP_HOME, label: 'Dashboard' };

interface PageHeaderProps {
  title: string;
  description?: ReactNode;
  /** Adds a breadcrumb trail back to the area's home page. Leave off on the home page itself. */
  breadcrumb?: boolean;
  /** The first crumb. Defaults to the business dashboard. */
  root?: Crumb;
  /** Pages between the root and this one. */
  parents?: readonly Crumb[];
  /** Shown next to the title, for example a status badge. */
  badge?: ReactNode;
  actions?: ReactNode;
  /** `hero` draws the larger title of an area's landing page. */
  size?: 'default' | 'hero';
}

export function PageHeader({
  title,
  description,
  breadcrumb = true,
  root = APP_ROOT,
  parents = [],
  badge,
  actions,
  size = 'default',
}: PageHeaderProps) {
  return (
    <div className="flex flex-col gap-2">
      {breadcrumb && (
        <nav aria-label="Breadcrumb">
          <ol className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
            {[root, ...parents].map((crumb) => (
              <li key={crumb.href} className="flex items-center gap-1">
                <Link
                  href={crumb.href}
                  className="rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {crumb.label}
                </Link>
                <ChevronRight aria-hidden="true" className="size-3.5 opacity-60" />
              </li>
            ))}
            <li aria-current="page" className="font-medium text-foreground">
              {title}
            </li>
          </ol>
        </nav>
      )}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1
              className={
                size === 'hero'
                  ? 'text-3xl font-extrabold tracking-tight sm:text-[2.5rem] sm:leading-[1.1]'
                  : 'text-2xl font-bold tracking-tight sm:text-[1.75rem] sm:leading-9'
              }
            >
              {title}
            </h1>
            {badge}
          </div>
          {description && (
            <p className="text-sm text-muted-foreground sm:text-base">{description}</p>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
