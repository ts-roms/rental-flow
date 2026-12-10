import { cn } from '../lib/cn';
import { Button } from './button';

export interface PaginationProps {
  /** Current page, starting at 1. */
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  /** Total number of records, shown next to the page position when given. */
  total?: number;
  disabled?: boolean;
  className?: string;
}

export function Pagination({
  page,
  totalPages,
  onPageChange,
  total,
  disabled = false,
  className,
}: PaginationProps) {
  const lastPage = Math.max(totalPages, 1);
  return (
    <nav
      aria-label="Pagination"
      className={cn('flex flex-wrap items-center justify-between gap-3', className)}
    >
      <p className="text-sm text-muted-foreground" aria-live="polite">
        Page {page} of {lastPage}
        {total !== undefined && ` · ${total} ${total === 1 ? 'record' : 'records'}`}
      </p>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || page >= lastPage}
          onClick={() => onPageChange(page + 1)}
        >
          Next
        </Button>
      </div>
    </nav>
  );
}
