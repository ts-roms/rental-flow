import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { Card } from './card';

export interface StatCardProps {
  label: string;
  value: ReactNode;
  /** A short qualifier under the value, for example a total amount. */
  detail?: ReactNode;
  className?: string;
}

/** One figure with its label. */
export function StatCard({ label, value, detail, className }: StatCardProps) {
  return (
    <Card className={cn('flex flex-col gap-1 p-4', className)}>
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
      {detail && <p className="text-sm text-muted-foreground">{detail}</p>}
    </Card>
  );
}
