import { TableHead } from '@rentflow/ui';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import type { ReactNode } from 'react';

interface SortableHeadProps {
  field: string;
  /** The applied sort: a field name, with a leading "-" for descending. */
  sort: string | undefined;
  onSort: (sort: string) => void;
  children: ReactNode;
}

/** A column heading that sorts by its field, then reverses on the next click. */
export function SortableHead({ field, sort, onSort, children }: SortableHeadProps) {
  const direction = sort === field ? 'ascending' : sort === `-${field}` ? 'descending' : undefined;
  const Icon =
    direction === 'ascending' ? ArrowUp : direction === 'descending' ? ArrowDown : ArrowUpDown;
  return (
    <TableHead aria-sort={direction ?? 'none'}>
      <button
        type="button"
        onClick={() => onSort(direction === 'ascending' ? `-${field}` : field)}
        className="inline-flex items-center gap-1.5 rounded uppercase tracking-wide hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {children}
        <Icon aria-hidden="true" className={direction ? 'size-3.5' : 'size-3.5 opacity-50'} />
      </button>
    </TableHead>
  );
}
