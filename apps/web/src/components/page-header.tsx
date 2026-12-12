import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

export interface Crumb {
  href: string;
  label: string;
}

/*
 * There is no breadcrumb trail: the side navigation already says where a page
 * is. A page below another (a booking below Bookings) keeps a link back to it.
 */
interface PageHeaderProps {
  title: string;
  description?: ReactNode;
  /** Set false to leave out the link back to the page above, where there is one. */
  breadcrumb?: boolean;
  /** Kept for callers; the area's home page is never linked back to. */
  root?: Crumb;
  /** The pages above this one, outermost first. The nearest is linked back to. */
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
  parents = [],
  badge,
  actions,
  size = 'default',
}: PageHeaderProps) {
  const back = parents.at(-1);
  return (
    <div className="flex flex-col gap-2">
      {breadcrumb && back && (
        <Link
          href={back.href}
          className="inline-flex items-center gap-1.5 self-start rounded text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {back.label}
        </Link>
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
