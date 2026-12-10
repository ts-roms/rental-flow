import { cn } from '@rentflow/ui';
import type { ReactNode } from 'react';
import { StoreImage } from './store-image';

/** The focus ring every link and custom control of the store shows. */
export const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';

/** A link inside running text. */
export const TEXT_LINK = `rounded font-medium text-primary underline-offset-4 hover:underline ${FOCUS_RING}`;

/**
 * Tints for tiles that have no picture of their own. Which one a tile gets
 * follows from its own id, so it is the same on every visit.
 */
const TONES = [
  'bg-chart-blue/15 text-chart-blue',
  'bg-chart-violet/15 text-chart-violet',
  'bg-chart-good/15 text-chart-good',
  'bg-chart-orange/15 text-chart-orange',
  'bg-primary/10 text-primary',
  'bg-chart-warning/15 text-chart-warning',
] as const;

export function toneOf(key: string): string {
  let sum = 0;
  for (let index = 0; index < key.length; index += 1)
    sum = (sum * 31 + key.charCodeAt(index)) % 997;
  return TONES[sum % TONES.length] ?? TONES[0];
}

/** Up to two initials of a name, for a mark when there is no logo. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.slice(0, 2).map((word) => Array.from(word)[0] ?? '');
  return letters.join('').toUpperCase() || '?';
}

/**
 * The business's logo, or a tile with its initials when it has none. Always
 * shown beside the written name, so it is decorative.
 */
export function StoreMark({
  name,
  logoPath,
  className,
}: {
  name: string;
  logoPath: string | null;
  className?: string;
}) {
  if (logoPath) {
    return (
      <StoreImage
        path={logoPath}
        alt=""
        ratio="aspect-square"
        fit="contain"
        eager
        className={cn('size-9 shrink-0 rounded-xl bg-transparent', className)}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-9 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-indigo-500 via-indigo-600 to-violet-600 text-sm font-bold leading-none text-white shadow-sm ring-1 ring-inset ring-white/15',
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  );
}

/** The top of a page: its main heading, a line under it, and an action beside it. */
export function PageHeading({
  title,
  description,
  action,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  /** Shown beside the title, such as a status badge. */
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words text-2xl font-bold tracking-tight sm:text-3xl">
            {title}
          </h1>
          {children}
        </div>
        {description && (
          <p className="max-w-2xl text-sm text-muted-foreground text-pretty sm:text-base">
            {description}
          </p>
        )}
      </div>
      {action}
    </div>
  );
}

/** A small round tile holding an icon, in the primary tint. */
export function IconTile({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary [&_svg]:size-5',
        className,
      )}
    >
      {children}
    </span>
  );
}
