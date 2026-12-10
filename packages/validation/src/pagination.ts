import { z } from 'zod';

export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 20;

/**
 * Query parameters accepted by every list endpoint.
 * `sort` is a comma-separated list of fields; a leading "-" means descending.
 */
export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  sort: z
    .string()
    .regex(/^-?[a-zA-Z][a-zA-Z0-9_.]*(,-?[a-zA-Z][a-zA-Z0-9_.]*)*$/, 'invalid sort expression')
    .optional(),
  q: z.string().trim().max(200).optional(),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export interface SortTerm {
  field: string;
  direction: 'asc' | 'desc';
}

/** Parses a validated `sort` expression, keeping only fields the endpoint allows. */
export function parseSort(sort: string | undefined, allowedFields: readonly string[]): SortTerm[] {
  if (!sort) return [];
  return sort
    .split(',')
    .map((term): SortTerm => {
      const descending = term.startsWith('-');
      return { field: descending ? term.slice(1) : term, direction: descending ? 'desc' : 'asc' };
    })
    .filter((term) => allowedFields.includes(term.field));
}

export function totalPages(total: number, pageSize: number): number {
  return total === 0 ? 0 : Math.ceil(total / pageSize);
}
