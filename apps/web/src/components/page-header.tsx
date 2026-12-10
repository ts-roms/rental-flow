import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { APP_HOME } from '@/lib/navigation';

export interface Crumb {
  href: string;
  label: string;
}

const APP_ROOT: Crumb = { href: APP_HOME, label: 'Overview' };

interface PageHeaderProps {
  title: string;
  description?: string;
  /** Adds a breadcrumb trail back to the area's home page. Leave off on the home page itself. */
  breadcrumb?: boolean;
  /** The first crumb. Defaults to the business overview. */
  root?: Crumb;
  /** Pages between the root and this one. */
  parents?: readonly Crumb[];
  /** Shown next to the title, for example a status badge. */
  badge?: ReactNode;
  actions?: ReactNode;
}

export function PageHeader({
  title,
  description,
  breadcrumb = true,
  root = APP_ROOT,
  parents = [],
  badge,
  actions,
}: PageHeaderProps) {
  return (
    <div className="flex flex-col gap-3">
      {breadcrumb && (
        <nav aria-label="Breadcrumb">
          <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
            {[root, ...parents].map((crumb) => (
              <li key={crumb.href} className="flex items-center gap-1.5">
                <Link
                  href={crumb.href}
                  className="rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {crumb.label}
                </Link>
                <ChevronRight aria-hidden="true" className="size-3.5" />
              </li>
            ))}
            <li aria-current="page" className="font-medium text-foreground">
              {title}
            </li>
          </ol>
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            {badge}
          </div>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions}
      </div>
    </div>
  );
}
