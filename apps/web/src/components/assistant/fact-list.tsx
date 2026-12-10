import type { AiFact } from '@rentflow/types';

/** The figures an answer or a suggestion rests on. */
export function FactList({ facts }: { facts: AiFact[] }) {
  if (facts.length === 0) return null;
  return (
    <dl className="divide-y divide-border rounded-lg border border-border bg-card text-sm">
      {facts.map((fact, index) => (
        <div key={index} className="flex items-baseline justify-between gap-4 px-3 py-1.5">
          <dt className="text-muted-foreground">{fact.label}</dt>
          <dd className="min-w-0 break-words text-right font-medium tabular-nums">{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Links come from the server as paths inside the staff application; anything else is not shown. */
export function isAppPath(href: string): boolean {
  return href.startsWith('/app/') || href === '/app';
}
