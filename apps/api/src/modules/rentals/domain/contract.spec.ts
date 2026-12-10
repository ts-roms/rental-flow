import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { CONTRACT_FIELDS } from '@rentflow/types';
import { buildContractPdf, printable, wrap } from './contract-pdf.js';
import {
  DEFAULT_CONTRACT_BODY,
  contractMoney,
  renderTemplate,
  unknownFields,
  type ContractValues,
} from './contract-template.js';

const values = Object.fromEntries(
  CONTRACT_FIELDS.map((field) => [field.key, `<${field.key}>`]),
) as ContractValues;

describe('contract templates', () => {
  it('fills every placeholder of the built-in wording', () => {
    expect(unknownFields(DEFAULT_CONTRACT_BODY)).toEqual([]);
    const text = renderTemplate(DEFAULT_CONTRACT_BODY, values);
    expect(text).not.toMatch(/\{\{/);
    expect(text).toContain('Rental agreement <contract.number>');
    expect(text).toContain('Renter: <customer.name>');
  });

  it('reports placeholders it cannot fill and leaves them visible', () => {
    const body = 'Hello {{ customer.name }}, your {{pet.name}} and {{ nope }}.';
    expect(unknownFields(body)).toEqual(['nope', 'pet.name']);
    expect(renderTemplate(body, values)).toBe(
      'Hello <customer.name>, your {{pet.name}} and {{ nope }}.',
    );
  });

  it('does not expand placeholders that arrive inside a value', () => {
    const tricky = { ...values, 'customer.name': '{{total}}' };
    expect(renderTemplate('{{customer.name}}', tricky)).toBe('{{total}}');
  });

  it('writes money with the currency code and thousands separators', () => {
    expect(contractMoney('1234567.5', 'PHP')).toBe('PHP 1,234,567.50');
    expect(contractMoney('950.00', 'PHP')).toBe('PHP 950.00');
    expect(contractMoney('0', 'USD')).toBe('USD 0.00');
  });
});

describe('contract PDF', () => {
  it('replaces characters the PDF fonts cannot draw', () => {
    expect(printable('“Niño” – ₱500 … 日本')).toBe('"Niño" - PHP 500 ... ??');
  });

  it('wraps to the width and splits words that are too long', async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const lines = wrap(`short words and ${'x'.repeat(200)} then more`, font, 10, 200);
    expect(lines.length).toBeGreaterThan(3);
    for (const line of lines) expect(font.widthOfTextAtSize(line, 10)).toBeLessThanOrEqual(200);
    expect(lines.join('').replace(/\s/g, '')).toContain('x'.repeat(200));
  });

  it('produces a readable PDF that grows to as many pages as it needs', async () => {
    const bytes = await buildContractPdf({
      title: 'Rental agreement BK-1',
      businessName: 'Acme Rentals',
      text: `# Terms\n\n${'A fairly long line of agreement text. '.repeat(400)}`,
      footer: 'BK-1',
    });
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-');
    const parsed = await PDFDocument.load(bytes);
    expect(parsed.getPageCount()).toBeGreaterThan(1);
    expect(parsed.getTitle()).toBe('Rental agreement BK-1');
  });
});
