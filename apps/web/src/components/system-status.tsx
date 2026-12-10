'use client';

import { ApiError } from '@rentflow/sdk';
import type { ReadinessReport } from '@rentflow/types';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
} from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';

const LABELS: Record<string, string> = {
  database: 'Database',
  redis: 'Queue and cache',
};

const KNOWN_DEPENDENCIES = Object.keys(LABELS);

interface Row {
  name: string;
  state: 'up' | 'down' | 'unknown';
  latencyMs?: number;
}

/** Turns the readiness result (or its failure) into one row per dependency. */
function toRows(report: ReadinessReport | undefined, error: unknown): Row[] {
  if (report) {
    return Object.entries(report.checks).map(([name, check]) => ({
      name,
      state: check.status,
      latencyMs: check.latencyMs,
    }));
  }
  if (error instanceof ApiError && error.status === 503) {
    // The API answered and named what is down; everything else it checks is up.
    const down = new Set(error.details.map((detail) => detail.path));
    return KNOWN_DEPENDENCIES.map((name) => ({ name, state: down.has(name) ? 'down' : 'up' }));
  }
  // The API itself did not answer, so its dependencies cannot be known.
  return KNOWN_DEPENDENCIES.map((name) => ({ name, state: 'unknown' }));
}

function StateBadge({ state }: { state: Row['state'] }) {
  if (state === 'up') return <Badge variant="success">Operational</Badge>;
  if (state === 'down') return <Badge variant="danger">Unavailable</Badge>;
  return <Badge variant="neutral">Unknown</Badge>;
}

export function SystemStatus() {
  const { data, error, isPending, isFetching, refetch } = useQuery({
    queryKey: ['health', 'ready'],
    queryFn: ({ signal }) => api.health.ready({ signal }),
    refetchInterval: 15_000,
    retry: false,
  });

  // After a failed refetch the query still holds the last successful report.
  // The latest result is what matters here, so an error always wins over it.
  const report = error ? undefined : data;
  const apiReachable = report !== undefined || (error instanceof ApiError && error.status !== 0);
  const rows = toRows(report, error);

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <CardTitle>System status</CardTitle>
          <CardDescription>Checked live against the API every 15 seconds.</CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching}>
          <RefreshCw aria-hidden="true" className={isFetching ? 'animate-spin' : undefined} />
          Refresh
        </Button>
      </CardHeader>
      <CardContent>
        {isPending ? (
          <div className="flex flex-col gap-3" role="status" aria-label="Loading system status">
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-full" />
          </div>
        ) : (
          <>
            <ul className="divide-y divide-border" aria-live="polite">
              <li className="flex items-center justify-between py-2.5 text-sm">
                <span>API</span>
                <StateBadge state={apiReachable ? 'up' : 'down'} />
              </li>
              {rows.map((row) => (
                <li key={row.name} className="flex items-center justify-between py-2.5 text-sm">
                  <span>{LABELS[row.name] ?? row.name}</span>
                  <span className="flex items-center gap-3">
                    {row.latencyMs !== undefined && (
                      <span className="tabular-nums text-muted-foreground">{row.latencyMs} ms</span>
                    )}
                    <StateBadge state={row.state} />
                  </span>
                </li>
              ))}
            </ul>
            {!apiReachable && (
              <p className="mt-3 text-sm text-destructive" role="alert">
                The API could not be reached. Check that it is running, then refresh.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
