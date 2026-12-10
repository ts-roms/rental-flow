import type { Paginated } from '@rentflow/sdk';
import { Pagination } from '@rentflow/ui';
import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';

interface PagedListProps<T> {
  query: UseQueryResult<Paginated<T>>;
  /** What is listed, completing "Loading …" and "We could not load …": "the products". */
  subject: string;
  /** Shown when the page holds no rows. */
  empty: ReactNode;
  onPageChange: (page: number) => void;
  /** Renders the rows. `stale` is true while a newer page loads behind the current one. */
  children: (items: T[], stale: boolean) => ReactNode;
}

/** The loading, error, empty, and paged states every server-paged table shares. */
export function PagedList<T>({ query, subject, empty, onPageChange, children }: PagedListProps<T>) {
  if (query.isPending) return <RowsSkeleton label={`Loading ${subject}`} rows={8} />;
  if (query.isError) {
    return (
      <ErrorState
        subject={subject}
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  if (query.data.items.length === 0) return empty;
  return (
    <>
      {children(query.data.items, query.isPlaceholderData)}
      <Pagination
        className="border-t border-border p-4"
        page={query.data.pagination.page}
        totalPages={query.data.pagination.totalPages}
        total={query.data.pagination.total}
        disabled={query.isPlaceholderData}
        onPageChange={onPageChange}
      />
    </>
  );
}
