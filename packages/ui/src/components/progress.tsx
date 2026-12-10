import { cn } from '../lib/cn';

export interface ProgressProps {
  /** Names what is being measured, for assistive technology. */
  label: string;
  value: number;
  max: number;
  /** Colours the bar to show how close the value is to its limit. */
  tone?: 'default' | 'warning' | 'danger';
  className?: string;
}

const TONES = {
  default: 'bg-primary',
  warning: 'bg-warning',
  danger: 'bg-destructive',
} as const;

/** A flat bar showing how much of a limit is used. */
export function Progress({ label, value, max, tone = 'default', className }: ProgressProps) {
  const safeMax = Math.max(max, 0);
  const shown = Math.min(Math.max(value, 0), safeMax);
  const percent = safeMax === 0 ? (value > 0 ? 100 : 0) : (shown / safeMax) * 100;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={shown}
      aria-valuetext={`${value} of ${max}`}
      className={cn('h-2 w-full overflow-hidden rounded-full bg-muted', className)}
    >
      <div className={cn('h-full rounded-full', TONES[tone])} style={{ width: `${percent}%` }} />
    </div>
  );
}
