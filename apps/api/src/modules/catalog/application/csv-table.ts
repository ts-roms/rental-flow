import type { ImportRowError } from '@rentflow/types';
import { MAX_IMPORT_ROWS, parseCsv } from '@rentflow/validation';
import { invalid } from './catalog.support.js';

export interface CsvRow {
  /** Row number in the file, counting the header as row 1. */
  number: number;
  /** Trimmed cell text by lower-cased header. Missing cells are ''. */
  cells: Record<string, string>;
}

export interface CsvTable {
  headers: string[];
  rows: CsvRow[];
}

/** Columns named "attr:<key>" carry category attributes. */
export const ATTRIBUTE_PREFIX = 'attr:';

/**
 * Reads a CSV with a header row. Throws 422 when the file as a whole is
 * unusable; per-row problems are the caller's to collect.
 */
export function readCsvTable(
  csv: string,
  required: readonly string[],
  known: readonly string[],
): CsvTable {
  const [headerRow, ...body] = parseCsv(csv);
  if (!headerRow) throw invalid('csv', 'The file is empty');
  const headers = headerRow.map((header) => header.trim().toLowerCase());
  const duplicate = headers.find((header, index) => header && headers.indexOf(header) !== index);
  if (duplicate) throw invalid('csv', `The column "${duplicate}" appears twice`);
  const missing = required.filter((column) => !headers.includes(column));
  if (missing.length > 0) throw invalid('csv', `Missing column: ${missing.join(', ')}`);
  const unknown = headers.filter(
    (header) => header && !known.includes(header) && !header.startsWith(ATTRIBUTE_PREFIX),
  );
  if (unknown.length > 0) throw invalid('csv', `Unknown column: ${unknown.join(', ')}`);
  if (body.length === 0) throw invalid('csv', 'The file has no rows below the header');
  if (body.length > MAX_IMPORT_ROWS) {
    throw invalid('csv', `A file can have at most ${MAX_IMPORT_ROWS} rows`);
  }
  return {
    headers,
    rows: body.map((cells, index) => ({
      number: index + 2,
      cells: Object.fromEntries(
        headers.map((header, column) => [header, (cells[column] ?? '').trim()]),
      ),
    })),
  };
}

/** The attribute cells of a row, keyed by attribute key. Empty cells are left out. */
export function attributeCells(row: CsvRow): Record<string, string> {
  return Object.fromEntries(
    Object.entries(row.cells)
      .filter(([header, value]) => header.startsWith(ATTRIBUTE_PREFIX) && value !== '')
      .map(([header, value]) => [header.slice(ATTRIBUTE_PREFIX.length), value]),
  );
}

export class ImportErrors {
  readonly list: ImportRowError[] = [];
  add(row: number, column: string | null, message: string): void {
    // A file full of the same mistake should not produce an unreadable response.
    if (this.list.length < 200) this.list.push({ row, column, message });
  }
  get any(): boolean {
    return this.list.length > 0;
  }
}
