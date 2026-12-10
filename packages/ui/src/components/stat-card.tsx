import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { Card } from './card';

export type StatTone = 'primary' | 'success' | 'warning' | 'danger' | 'accent' | 'neutral';

const ICON_TONES: Record<StatTone, string> = {
  primary: 'bg-primary/10 text-primary',
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/15 text-warning',
  danger: 'bg-destructive/10 text-destructive',
  accent: 'bg-accent/10 text-accent',
  neutral: 'bg-muted text-muted-foreground',
};

export interface StatCardProps {
  label: string;
  value: ReactNode;
  /** A short qualifier under the value, for example a total amount. */
  detail?: ReactNode;
  /** A small icon shown in a tinted tile beside the figure. */
  icon?: ReactNode;
  /** The colour of the icon tile. */
  tone?: StatTone;
  className?: string;
}

/** One figure with its label. */
export function StatCard({
  label,
  value,
  detail,
  icon,
  tone = 'primary',
  className,
}: StatCardProps) {
  return (
    <Card className={cn('flex items-start gap-3.5 p-4', className)}>
      {icon && (
        <div
          aria-hidden="true"
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-lg [&_svg]:size-5',
            ICON_TONES[tone],
          )}
        >
          {icon}
        </div>
      )}
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-sm font-medium text-muted-foreground">{label}</p>
        <p className="text-2xl font-bold tracking-tight">{value}</p>
        {detail && <p className="text-sm text-muted-foreground">{detail}</p>}
      </div>
    </Card>
  );
}
