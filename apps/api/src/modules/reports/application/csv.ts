export interface CsvColumn<Row> {
  header: string;
  /** Numbers and amounts are written as they are; everything else is treated as text. */
  kind: 'text' | 'number';
  value: (row: Row) => string | number;
}

/**
 * A spreadsheet treats a cell that starts with one of these as a formula. Text
 * that comes from people (names, reasons) is defused with a leading apostrophe.
 */
const FORMULA_START = /^[=+\-@\t\r]/;
/** Tells spreadsheets the file is UTF-8. */
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

function cell(value: string | number, kind: 'text' | 'number'): string {
  const text = String(value);
  // A number column only ever holds a number: anything else is written as text.
  if (kind === 'number' && /^-?\d+(\.\d+)?$/.test(text)) return text;
  const safe = FORMULA_START.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** RFC 4180 text with a byte-order mark, so spreadsheets read it as UTF-8. */
export function toCsv<Row>(columns: CsvColumn<Row>[], rows: Row[]): string {
  const lines = [
    columns.map((column) => cell(column.header, 'text')).join(','),
    ...rows.map((row) => columns.map((column) => cell(column.value(row), column.kind)).join(',')),
  ];
  return `${BYTE_ORDER_MARK}${lines.join('\r\n')}\r\n`;
}
