import { CardDescription, CardHeader, CardTitle, cn } from '@rentflow/ui';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/** The icon tile that starts a card heading. */
export function CardIconTile({
  icon: Icon,
  tone = 'primary',
}: {
  icon: LucideIcon;
  tone?: 'primary' | 'success' | 'muted';
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-10 shrink-0 items-center justify-center rounded-xl',
        tone === 'success'
          ? 'bg-success/15 text-success'
          : tone === 'muted'
            ? 'bg-muted text-muted-foreground'
            : 'bg-primary/10 text-primary',
      )}
    >
      <Icon className="size-5" />
    </span>
  );
}

/** A card heading with an icon tile, a line on what the card holds, and room for an action. */
export function IconCardHeader({
  icon: Icon,
  title,
  description,
  aside,
  tone = 'primary',
}: {
  icon: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  aside?: ReactNode;
  /** The tile's colour: muted for something switched off, success for something live. */
  tone?: 'primary' | 'success' | 'muted';
}) {
  return (
    <CardHeader className="flex flex-row flex-wrap items-start gap-3 space-y-0">
      <CardIconTile icon={Icon} tone={tone} />
      <div className="flex min-w-48 flex-1 flex-col gap-0.5">
        <CardTitle className="text-base leading-tight">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </div>
      {aside}
    </CardHeader>
  );
}
