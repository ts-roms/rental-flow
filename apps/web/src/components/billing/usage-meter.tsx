import { Progress } from '@rentflow/ui';
import type { ReactNode } from 'react';
import { formatLimit } from '@/lib/format';

/** Close to the limit from 80% used; at the limit once nothing is left. */
function tone(used: number, limit: number): 'default' | 'warning' | 'danger' {
  if (used >= limit) return 'danger';
  if (used * 5 >= limit * 4) return 'warning';
  return 'default';
}

interface UsageMeterProps {
  label: string;
  used: number;
  /** Null means unlimited, which has no bar. */
  limit: number | null;
  /** A small icon before the label. */
  icon?: ReactNode;
}

export function UsageMeter({ label, used, limit, icon }: UsageMeterProps) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-4 text-sm">
        <span className="flex items-center gap-2.5 font-medium">
          {icon && (
            <span
              aria-hidden="true"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground [&_svg]:size-4"
            >
              {icon}
            </span>
          )}
          {label}
        </span>
        <span className="tabular-nums">
          <span className="font-semibold">{used.toLocaleString()}</span>
          <span className="text-muted-foreground"> / {formatLimit(limit)}</span>
        </span>
      </div>
      {limit !== null && (
        <Progress label={`${label} used`} value={used} max={limit} tone={tone(used, limit)} />
      )}
    </div>
  );
}
