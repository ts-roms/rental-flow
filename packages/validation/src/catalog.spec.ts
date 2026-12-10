import { describe, expect, it } from 'vitest';
import {
  csvCell,
  parseCsv,
  toCsv,
  validateAttributeValues,
  type AttributeRule,
} from './attributes.js';
import {
  attributeKeyFromLabel,
  clockToMinutes,
  createAssetSchema,
  createAttributeSchema,
  minutesToClock,
  productLinksSchema,
  resourceScheduleSchema,
  stockTransferSchema,
} from './catalog.js';

const rule = (
  partial: Partial<AttributeRule> & Pick<AttributeRule, 'key' | 'dataType'>,
): AttributeRule => ({
  label: partial.key,
  scope: 'PRODUCT',
  isRequired: false,
  options: [],
  validation: {},
  ...partial,
});

const RULES: AttributeRule[] = [
  rule({
    key: 'make',
    dataType: 'TEXT',
    isRequired: true,
    label: 'Make',
    validation: { maxLength: 10 },
  }),
  rule({ key: 'year', dataType: 'NUMBER', validation: { min: 1950, max: 2100 } }),
  rule({ key: 'automatic', dataType: 'BOOLEAN' }),
  rule({ key: 'registered', dataType: 'DATE' }),
  rule({ key: 'fuel', dataType: 'SELECT', options: ['Gasoline', 'Diesel'] }),
  rule({ key: 'extras', dataType: 'MULTI_SELECT', options: ['GPS', 'Child seat', 'Roof rack'] }),
  rule({ key: 'plate', dataType: 'TEXT', scope: 'ASSET', isRequired: true, label: 'Plate' }),
];

const check = (input: Record<string, unknown>, scope: 'PRODUCT' | 'ASSET' = 'PRODUCT') =>
  validateAttributeValues(RULES, scope, input);
const issuesOf = (input: Record<string, unknown>, scope: 'PRODUCT' | 'ASSET' = 'PRODUCT') => {
  const result = check(input, scope);
  return result.ok
    ? {}
    : Object.fromEntries(result.issues.map((issue) => [issue.key, issue.message]));
};

describe('validateAttributeValues', () => {
  it('accepts valid values of every type and normalises them', () => {
    const result = check({
      make: '  Toyota ',
      year: '2021',
      automatic: 'yes',
      registered: '2024-02-29',
      fuel: 'Diesel',
      extras: ['Roof rack', 'GPS', 'GPS'],
    });
    expect(result).toEqual({
      ok: true,
      values: {
        make: 'Toyota',
        year: 2021,
        automatic: true,
        registered: '2024-02-29',
        fuel: 'Diesel',
        // De-duplicated and in the order the options are defined.
        extras: ['GPS', 'Roof rack'],
      },
    });
  });

  it('applies only the rules of the requested scope', () => {
    // "plate" is required, but for assets — not for the product.
    expect(check({ make: 'Toyota' }).ok).toBe(true);
    expect(issuesOf({}, 'ASSET')).toEqual({ plate: 'Plate is required' });
    // A product attribute sent for an asset is an unknown key there.
    expect(issuesOf({ plate: 'ABC 123', make: 'Toyota' }, 'ASSET')).toEqual({
      make: 'This category has no such attribute',
    });
  });

  it('requires required attributes and treats blank values as not set', () => {
    expect(issuesOf({})).toEqual({ make: 'Make is required' });
    expect(issuesOf({ make: '   ' })).toEqual({ make: 'Make is required' });
    const result = check({ make: 'Kia', year: '', fuel: null, extras: [] });
    expect(result).toEqual({ ok: true, values: { make: 'Kia' } });
  });

  it('refuses keys the category does not define', () => {
    expect(issuesOf({ make: 'Kia', colour: 'red' })).toEqual({
      colour: 'This category has no such attribute',
    });
  });

  it.each([
    [{ year: 'abc' }, 'year', 'Enter a number'],
    [{ year: 1949 }, 'year', 'Must be 1950 or more'],
    [{ year: 2101 }, 'year', 'Must be 2100 or less'],
    [{ year: Number.POSITIVE_INFINITY }, 'year', 'Enter a number'],
    [{ year: '1e3' }, 'year', 'Enter a number'],
    [{ automatic: 'maybe' }, 'automatic', 'Choose yes or no'],
    [{ registered: '2023-02-29' }, 'registered', 'Enter a date as YYYY-MM-DD'],
    [{ registered: '01/02/2024' }, 'registered', 'Enter a date as YYYY-MM-DD'],
    [{ fuel: 'Coal' }, 'fuel', 'Choose one of: Gasoline, Diesel'],
    [{ fuel: ['Diesel'] }, 'fuel', 'Choose one of: Gasoline, Diesel'],
    [{ extras: ['GPS', 'Jetpack'] }, 'extras', 'Not in the list: Jetpack'],
    [{ extras: 7 }, 'extras', 'Choose from the list'],
    [{ make: 'A very long make' }, 'make', 'Use at most 10 characters'],
    [{ make: 42 }, 'make', 'Enter text'],
  ])('rejects %j', (input, key, message) => {
    expect(issuesOf({ make: 'Kia', ...input })[key]).toBe(message);
  });

  it('reads a semicolon-separated cell as a multi-select', () => {
    const result = check({ make: 'Kia', extras: 'Child seat; GPS' });
    expect(result.ok && result.values.extras).toEqual(['GPS', 'Child seat']);
  });

  it('reports every problem at once', () => {
    expect(Object.keys(issuesOf({ year: 'x', fuel: 'Coal' })).sort()).toEqual([
      'fuel',
      'make',
      'year',
    ]);
  });
});

describe('CSV', () => {
  it('parses quoted fields, escaped quotes, embedded line breaks, and CRLF', () => {
    const text = '﻿name,notes\r\n"Tent, large","He said ""hi""\nsecond line"\r\n\r\nChair,\n';
    expect(parseCsv(text)).toEqual([
      ['name', 'notes'],
      ['Tent, large', 'He said "hi"\nsecond line'],
      ['Chair', ''],
    ]);
  });

  it('round-trips what it writes', () => {
    const rows = [
      ['a', 'b'],
      ['x,y', 'line\nbreak'],
      ['"quoted"', ''],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });

  it('neutralises cells a spreadsheet would run as a formula', () => {
    expect(csvCell('=HYPERLINK("http://evil")')).toBe('"\'=HYPERLINK(""http://evil"")"');
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('@cmd')).toBe("'@cmd");
    // Numbers are data, not text: a negative amount stays a number.
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(null)).toBe('');
  });
});

describe('catalogue schemas', () => {
  it('derives attribute keys from labels', () => {
    expect(attributeKeyFromLabel('Plate number')).toBe('plate_number');
    expect(attributeKeyFromLabel("Driver's licence No.")).toBe('driver_s_licence_no');
    expect(attributeKeyFromLabel('Décor  type')).toBe('decor_type');
    expect(attributeKeyFromLabel('4x4')).toBe('attr_4x4');
  });

  it('requires options for choice attributes and refuses them elsewhere', () => {
    const base = { label: 'Fuel', scope: 'PRODUCT' as const };
    expect(createAttributeSchema.safeParse({ ...base, dataType: 'SELECT' }).success).toBe(false);
    expect(
      createAttributeSchema.safeParse({ ...base, dataType: 'SELECT', options: ['A'] }).success,
    ).toBe(true);
    expect(
      createAttributeSchema.safeParse({ ...base, dataType: 'TEXT', options: ['A'] }).success,
    ).toBe(false);
    expect(
      createAttributeSchema.safeParse({ ...base, dataType: 'SELECT', options: ['A', 'A'] }).success,
    ).toBe(false);
    expect(
      createAttributeSchema.safeParse({ ...base, dataType: 'SELECT', options: ['A;B'] }).success,
    ).toBe(false);
    expect(
      createAttributeSchema.safeParse({
        ...base,
        dataType: 'NUMBER',
        validation: { min: 5, max: 1 },
      }).success,
    ).toBe(false);
  });

  it('checks asset tags and money', () => {
    const id = '0193a3c2-7b1e-7000-8000-000000000001';
    const asset = { productId: id, branchId: id, assetTag: 'CAM-001' };
    expect(createAssetSchema.safeParse(asset).success).toBe(true);
    expect(createAssetSchema.safeParse({ ...asset, assetTag: 'has space' }).success).toBe(false);
    expect(createAssetSchema.safeParse({ ...asset, purchaseCost: '12.345' }).success).toBe(false);
    expect(createAssetSchema.safeParse({ ...asset, purchaseDate: '2024-13-01' }).success).toBe(
      false,
    );
    expect(createAssetSchema.parse({ ...asset, serialNumber: '' }).serialNumber).toBeNull();
  });

  it('refuses a transfer to the same branch and duplicate links', () => {
    const id = '0193a3c2-7b1e-7000-8000-000000000001';
    expect(
      stockTransferSchema.safeParse({
        productId: id,
        fromBranchId: id,
        toBranchId: id,
        quantity: 1,
      }).success,
    ).toBe(false);
    const link = { type: 'ADD_ON' as const, linkedProductId: id };
    expect(productLinksSchema.safeParse({ links: [link, link] }).success).toBe(false);
    expect(
      productLinksSchema.safeParse({ links: [link, { ...link, type: 'ACCESSORY' }] }).success,
    ).toBe(true);
  });

  it('converts clock times', () => {
    expect(clockToMinutes('09:30')).toBe(570);
    expect(clockToMinutes('24:00')).toBe(1440);
    expect(minutesToClock(570)).toBe('09:30');
    expect(minutesToClock(1440)).toBe('24:00');
  });

  it('validates weekly schedules', () => {
    const window = (dayOfWeek: number, opens: string, closes: string, slotMinutes = 60) => ({
      dayOfWeek,
      opens,
      closes,
      slotMinutes,
    });
    const ok = (windows: unknown[]) => resourceScheduleSchema.safeParse({ windows }).success;
    expect(ok([])).toBe(true);
    expect(
      ok([window(0, '06:00', '12:00'), window(0, '12:00', '24:00'), window(1, '06:00', '12:00')]),
    ).toBe(true);
    expect(ok([window(0, '12:00', '06:00')])).toBe(false);
    expect(ok([window(0, '06:00', '11:30')])).toBe(false);
    expect(ok([window(0, '06:00', '11:30', 30)])).toBe(true);
    expect(ok([window(0, '06:00', '12:00'), window(0, '11:00', '13:00')])).toBe(false);
    expect(ok([window(7, '06:00', '12:00')])).toBe(false);
    expect(ok([window(0, '6:00', '12:00')])).toBe(false);
  });
});
