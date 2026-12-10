import { Badge, Button } from '@rentflow/ui';
import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';

interface ListSectionProps<T> {
  query: UseQueryResult<T[]>;
  /** What is listed, completing "We could not load …" and "Loading …". */
  subject: string;
  description: ReactNode;
  /** Shown beside the description, for example an Add button. */
  action?: ReactNode;
  /** Shown when the list loaded and holds nothing. */
  empty: ReactNode;
  children: (items: T[]) => ReactNode;
}

/** A short list that loads in one request, with its loading, error, and empty states. */
export function ListSection<T>({
  query,
  subject,
  description,
  action,
  empty,
  children,
}: ListSectionProps<T>) {
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
        <p className="max-w-2xl text-sm text-muted-foreground">{description}</p>
        {action}
      </div>
      {query.data ? (
        query.data.length === 0 ? (
          empty
        ) : (
          children(query.data)
        )
      ) : query.isPending ? (
        <RowsSkeleton label={`Loading ${subject}`} />
      ) : (
        <ErrorState
          subject={subject}
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      )}
    </>
  );
}

/** The Edit and Delete buttons at the end of a table row. */
export function RowActions({
  name,
  onEdit,
  onDelete,
  deleteLabel = 'Delete',
}: {
  /** Names the row for assistive technology. */
  name: string;
  onEdit?: () => void;
  onDelete: () => void;
  deleteLabel?: string;
}) {
  return (
    <span className="flex justify-end gap-2">
      {onEdit && (
        <Button variant="outline" size="sm" aria-label={`Edit ${name}`} onClick={onEdit}>
          Edit
        </Button>
      )}
      <Button
        variant="outline"
        size="sm"
        className="text-destructive"
        aria-label={`${deleteLabel} ${name}`}
        onClick={onDelete}
      >
        {deleteLabel}
      </Button>
    </span>
  );
}

export function ActiveBadge({ active }: { active: boolean }) {
  return active ? <Badge variant="success">Active</Badge> : <Badge>Inactive</Badge>;
}
