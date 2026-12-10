import { describe, expect, it } from 'vitest';
import { toCsv, type CsvColumn } from './csv.js';
import { percent } from './reports.service.js';

interface Row {
  name: string;
  amount: string;
}
const columns: CsvColumn<Row>[] = [
  { header: 'Name', kind: 'text', value: (row) => row.name },
  { header: 'Amount', kind: 'number', value: (row) => row.amount },
];
const lines = (rows: Row[]) => toCsv(columns, rows).slice(1).split('\r\n');

describe('CSV files', () => {
  it('starts with a byte-order mark and ends every line with CRLF', () => {
    const csv = toCsv(columns, [{ name: 'Ana', amount: '10.00' }]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1)).toBe('"Name","Amount"\r\n"Ana",10.00\r\n');
  });

  it('quotes text and doubles quotes inside it', () => {
    expect(lines([{ name: 'Ana "the boss", Inc.\nManila', amount: '1' }])[1]).toBe(
      '"Ana ""the boss"", Inc.\nManila",1',
    );
  });

  it.each(['=1+1', '+63917', '-2+3', '@SUM(A1)', '\tx', '\rx'])(
    'defuses text a spreadsheet would run as a formula: %j',
    (name) => {
      expect(lines([{ name, amount: '1' }])[1]).toBe(`"'${name}",1`);
    },
  );

  it('writes a number column as text when it does not hold a number', () => {
    expect(lines([{ name: 'A', amount: '=HYPERLINK("x")' }])[1]).toBe('"A","\'=HYPERLINK(""x"")"');
    expect(lines([{ name: 'A', amount: '-12.50' }])[1]).toBe('"A",-12.50');
  });
});

describe('percent', () => {
  it('is a share of the whole to one decimal, never above 100, and zero of nothing', () => {
    expect(percent(1, 3)).toBe('33.3');
    expect(percent(3, 3)).toBe('100.0');
    expect(percent(5, 3)).toBe('100.0');
    expect(percent(0, 0)).toBe('0.0');
    expect(percent(4, 0)).toBe('0.0');
  });
});
