import { CardHeader, cn } from '@rentflow/ui';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/** The heading of one step of the booking form: its number, what it is, and a line about it. */
export function StepHeader({
  step,
  icon: Icon,
  title,
  description,
  done = false,
}: {
  step: number;
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  /** Shows the step as filled in. */
  done?: boolean;
}) {
  return (
    <CardHeader className="flex flex-row items-start gap-3 space-y-0">
      <span
        aria-hidden="true"
        className={cn(
          'relative inline-flex size-10 shrink-0 items-center justify-center rounded-xl [&_svg]:size-5',
          done ? 'bg-success/15 text-success' : 'bg-primary/10 text-primary',
        )}
      >
        <Icon />
        <span
          className={cn(
            'absolute -right-1.5 -top-1.5 inline-flex size-5 items-center justify-center rounded-full border-2 border-card text-[0.625rem] font-bold tabular-nums',
            done ? 'bg-success text-white' : 'bg-primary text-primary-foreground',
          )}
        >
          {step}
        </span>
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <h2 className="text-base font-semibold leading-tight">{title}</h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
    </CardHeader>
  );
}
