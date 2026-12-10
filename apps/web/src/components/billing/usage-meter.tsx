import { Progress } from '@rentflow/ui';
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
}

export function UsageMeter({ label, used, limit }: UsageMeterProps) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <span className="font-medium">{label}</span>
        <span className="tabular-nums text-muted-foreground">
          {used.toLocaleString()} / {formatLimit(limit)}
        </span>
      </div>
      {limit !== null && (
        <Progress label={`${label} used`} value={used} max={limit} tone={tone(used, limit)} />
      )}
    </div>
  );
}
