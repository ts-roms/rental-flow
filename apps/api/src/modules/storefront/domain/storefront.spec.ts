import { describe, expect, it } from 'vitest';
import {
  capAvailable,
  datesOfMonth,
  dayStatus,
  displayAttribute,
  domainRecord,
  imagePath,
  lowestPrice,
  provesControl,
  summarize,
} from './storefront.js';

describe('storefront helpers', () => {
  it('cuts a long description at a word and leaves a short one alone', () => {
    expect(summarize('  A compact   sedan.\nSeats five. ')).toBe('A compact sedan. Seats five.');
    const long = `${'word '.repeat(60)}end`;
    const cut = summarize(long, 40);
    expect(cut.length).toBeLessThanOrEqual(41);
    expect(cut.endsWith('…')).toBe(true);
    expect(cut).not.toMatch(/wor…$/);
  });

  it('shows attribute values the way a visitor reads them', () => {
    const number = { label: 'Seats', dataType: 'NUMBER' as const, unit: 'people' };
    expect(displayAttribute(number, 5)).toEqual({ label: 'Seats', value: '5 people' });
    const flag = { label: 'Automatic', dataType: 'BOOLEAN' as const, unit: '' };
    expect(displayAttribute(flag, true)?.value).toBe('Yes');
    expect(displayAttribute(flag, false)?.value).toBe('No');
    const many = { label: 'Colours', dataType: 'MULTI_SELECT' as const, unit: '' };
    expect(displayAttribute(many, ['Red', 'Blue'])?.value).toBe('Red, Blue');
    const text = { label: 'Designer', dataType: 'TEXT' as const, unit: 'ignored' };
    expect(displayAttribute(text, 'Rajo')?.value).toBe('Rajo');
    expect(displayAttribute(text, '  ')).toBeNull();
    expect(displayAttribute(text, undefined)).toBeNull();
  });

  it('never tells a visitor the whole stock count', () => {
    expect(capAvailable(500, 1)).toBe(5);
    expect(capAvailable(500, 20)).toBe(20);
    expect(capAvailable(3, 1)).toBe(3);
    expect(capAvailable(0, 4)).toBe(0);
    expect(capAvailable(-2, 1)).toBe(0);
  });

  it('labels a day by what is left', () => {
    const open = { past: false, closed: false };
    expect(dayStatus({ ...open, total: 4, available: 4 })).toBe('FREE');
    expect(dayStatus({ ...open, total: 4, available: 1 })).toBe('LIMITED');
    expect(dayStatus({ ...open, total: 4, available: 0 })).toBe('FULL');
    expect(dayStatus({ ...open, total: 0, available: 0 })).toBe('FULL');
    expect(dayStatus({ past: false, closed: true, total: 4, available: 4 })).toBe('CLOSED');
    // A day that has gone is past whatever else is true of it.
    expect(dayStatus({ past: true, closed: true, total: 4, available: 4 })).toBe('PAST');
  });

  it('lists every date of a month, leap years included', () => {
    expect(datesOfMonth('2027-02')).toHaveLength(28);
    expect(datesOfMonth('2028-02')).toHaveLength(29);
    const december = datesOfMonth('2027-12');
    expect([december[0], december[30]]).toEqual(['2027-12-01', '2027-12-31']);
  });

  it('proves control of a domain only with the exact record', () => {
    const record = domainRecord('rentals.example.com', 'abc123');
    expect(record).toEqual({
      type: 'TXT',
      name: '_rentflow-verify.rentals.example.com',
      value: 'rentflow-verify=abc123',
    });
    expect(provesControl([['v=spf1 -all'], ['rentflow-verify=abc123']], 'abc123')).toBe(true);
    // DNS may hand a record back in pieces.
    expect(provesControl([['rentflow-ver', 'ify=abc123']], 'abc123')).toBe(true);
    expect(provesControl([['rentflow-verify=abc1234']], 'abc123')).toBe(false);
    expect(provesControl([['rentflow-verify=other']], 'abc123')).toBe(false);
    expect(provesControl([], 'abc123')).toBe(false);
  });

  it('finds the lowest price and builds picture paths', () => {
    const rate = (value: string) => ({ amount: { toFixed: () => value }, unit: value });
    expect(lowestPrice([rate('1000.00'), rate('99.50'), rate('100.00')])?.unit).toBe('99.50');
    expect(lowestPrice([])).toBeNull();
    expect(imagePath('acme', 'id-1')).toBe('/api/v1/store/acme/images/id-1');
  });
});
