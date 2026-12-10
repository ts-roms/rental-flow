import { Decimal, ZERO } from '@rentflow/database';
import { describe, expect, it } from 'vitest';
import {
  deductionPosting,
  isBalanced,
  paymentPosting,
  refundPosting,
  spread,
  taxFraction,
  taxPortion,
  type PostingLine,
  type PostingPart,
} from './posting.js';

const d = (value: string | number) => new Decimal(value);
const show = (lines: PostingLine[]) =>
  Object.fromEntries(
    lines.map((line) => [
      line.account,
      line.debit.gt(ZERO) ? `Dr ${line.debit.toFixed(2)}` : `Cr ${line.credit.toFixed(2)}`,
    ]),
  );
const part = (
  target: PostingPart['target'],
  amount: string,
  extra: Partial<PostingPart> = {},
): PostingPart => ({ target, chargeType: null, amount: d(amount), paidBefore: ZERO, ...extra });

// A booking of 1,120.00 that includes 120.00 of tax.
const fraction = taxFraction(d('1120'), d('120'));

describe('ledger postings', () => {
  it('splits a payment into income, tax collected, and deposit held', () => {
    const lines = paymentPosting(
      'CASH',
      [part('BOOKING', '1120'), part('DEPOSIT', '3000')],
      fraction,
    );
    expect(show(lines)).toEqual({
      CASH: 'Dr 4120.00',
      RENTAL_REVENUE: 'Cr 1000.00',
      TAX_PAYABLE: 'Cr 120.00',
      DEPOSITS_HELD: 'Cr 3000.00',
    });
    expect(isBalanced(lines)).toBe(true);
  });

  it('never treats a deposit as income, whatever the method', () => {
    for (const method of [
      'CASH',
      'BANK_TRANSFER',
      'E_WALLET',
      'CARD_TERMINAL',
      'ONLINE',
    ] as const) {
      const lines = paymentPosting(method, [part('DEPOSIT', '500')], fraction);
      expect(lines).toHaveLength(2);
      expect(show(lines).DEPOSITS_HELD).toBe('Cr 500.00');
      expect(isBalanced(lines)).toBe(true);
    }
  });

  it('puts each kind of charge in its own account, taxing only extensions', () => {
    const charge = (chargeType: PostingPart['chargeType']) =>
      show(paymentPosting('CASH', [part('CHARGE', '112', { chargeType })], fraction));
    expect(charge('LATE_FEE')).toEqual({ CASH: 'Dr 112.00', LATE_FEES: 'Cr 112.00' });
    expect(charge('DAMAGE')).toEqual({ CASH: 'Dr 112.00', DAMAGE_RECOVERIES: 'Cr 112.00' });
    expect(charge('MISSING_ITEM')).toEqual({ CASH: 'Dr 112.00', DAMAGE_RECOVERIES: 'Cr 112.00' });
    expect(charge('SERVICE')).toEqual({ CASH: 'Dr 112.00', SERVICE_REVENUE: 'Cr 112.00' });
    expect(charge('EXTENSION')).toEqual({
      CASH: 'Dr 112.00',
      RENTAL_REVENUE: 'Cr 100.00',
      TAX_PAYABLE: 'Cr 12.00',
    });
  });

  it('moves a deducted deposit from the liability to income, with no cash', () => {
    const lines = deductionPosting(
      { target: 'CHARGE', chargeType: 'DAMAGE', amount: d('2500'), paidBefore: ZERO },
      fraction,
    );
    expect(show(lines)).toEqual({ DEPOSITS_HELD: 'Dr 2500.00', DAMAGE_RECOVERIES: 'Cr 2500.00' });
    expect(isBalanced(lines)).toBe(true);
  });

  it('reverses exactly what was recognised when refunding', () => {
    const lines = refundPosting(
      'CASH',
      part('BOOKING', '1120', { paidBefore: d('1120') }),
      fraction,
    );
    expect(show(lines)).toEqual({
      RENTAL_REVENUE: 'Dr 1000.00',
      TAX_PAYABLE: 'Dr 120.00',
      CASH: 'Cr 1120.00',
    });
    const deposit = refundPosting('BANK_TRANSFER', part('DEPOSIT', '3000'), fraction);
    expect(show(deposit)).toEqual({ DEPOSITS_HELD: 'Dr 3000.00', BANK: 'Cr 3000.00' });
  });

  it('keeps tax exact however a bill is split', () => {
    // 100.00 with 10.71 of tax, paid in three parts of 33.33, 33.33, 33.34.
    const awkward = taxFraction(d('100'), d('10.71'));
    let paid = ZERO;
    let tax = ZERO;
    for (const amount of ['33.33', '33.33', '33.34']) {
      tax = tax.plus(taxPortion(awkward, paid, d(amount), 1));
      paid = paid.plus(amount);
    }
    expect(tax.toFixed(2)).toBe('10.71');
    // Refund 50.00, then the rest: tax returns to exactly zero.
    for (const amount of ['50', '50']) {
      tax = tax.minus(taxPortion(awkward, paid, d(amount), -1));
      paid = paid.minus(amount);
    }
    expect(tax.toFixed(2)).toBe('0.00');
  });

  it('balances for a thousand awkward splits', () => {
    let seed = 7;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let run = 0; run < 1000; run += 1) {
      const charges = d((next() * 9000 + 1).toFixed(2));
      const tax = d((Number(charges) * next() * 0.2).toFixed(2));
      const each = taxFraction(charges, tax);
      const amount = d((Number(charges) * next()).toFixed(2));
      if (amount.lte(ZERO)) continue;
      const lines = paymentPosting(
        'ONLINE',
        [
          part('BOOKING', amount.toFixed(2), { paidBefore: charges.minus(amount) }),
          part('DEPOSIT', (next() * 500 + 0.01).toFixed(2)),
          part('CHARGE', (next() * 300 + 0.01).toFixed(2), { chargeType: 'EXTENSION' }),
        ],
        each,
      );
      expect(isBalanced(lines)).toBe(true);
      for (const line of lines) {
        expect(line.debit.gte(ZERO) && line.credit.gte(ZERO)).toBe(true);
        expect(line.debit.decimalPlaces()).toBeLessThanOrEqual(2);
        expect(line.credit.decimalPlaces()).toBeLessThanOrEqual(2);
      }
    }
  });
});

describe('spreading a payment over what is owed', () => {
  const owed = [
    { target: 'BOOKING' as const, chargeId: null, outstanding: d('1000') },
    { target: 'DEPOSIT' as const, chargeId: null, outstanding: d('500') },
    { target: 'CHARGE' as const, chargeId: 'c1', outstanding: d('0') },
    { target: 'CHARGE' as const, chargeId: 'c2', outstanding: d('200') },
  ];
  const amounts = (value: string) =>
    spread(d(value), owed)?.map((each) => `${each.target}:${each.amount.toFixed(2)}`);

  it('fills each in order and skips what is settled', () => {
    expect(amounts('400')).toEqual(['BOOKING:400.00']);
    expect(amounts('1200')).toEqual(['BOOKING:1000.00', 'DEPOSIT:200.00']);
    expect(amounts('1700')).toEqual(['BOOKING:1000.00', 'DEPOSIT:500.00', 'CHARGE:200.00']);
  });

  it('refuses more than is owed', () => {
    expect(amounts('1700.01')).toBeUndefined();
    expect(spread(d('1'), [])).toBeNull();
  });
});
