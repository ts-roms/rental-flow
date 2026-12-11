import { randomUUID } from 'node:crypto';
import type {
  BookingDetail,
  BookingFinance,
  BranchInfo,
  BusinessProfile,
  CategoryDetail,
  CheckOutReadiness,
  CustomerInfo,
  DocumentInfo,
  DownloadLink,
  FinanceSummary,
  LedgerEntryInfo,
  OutstandingRow,
  PaymentInfo,
  ProductDetail,
  ReceiptInfo,
  RefundInfo,
  RentalDetail,
  TrialBalance,
} from '@rentflow/types';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  SANDBOX_SIGNATURE_HEADER,
  signSandboxPayload,
} from '../src/modules/payments/providers/sandbox.provider.js';
import { Browser, bootTestApp, inviteAndAccept, type TestApp } from './harness.js';

let sequence = 0;
const unique = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(sequence += 1)}`;
const at = (date: string, time = '00:00') => `${date}T${time}:00+08:00`;
const WEBHOOK_SECRET = process.env.PAYMENT_WEBHOOK_SECRET!;
const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());

interface Reply<T> {
  status: number;
  body: { data: T; error?: { code: string; details?: { path: string; message: string }[] } };
}

describe('Payments, deposits, refunds, and the ledger', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.resetRateLimits();
  });

  const detailsOf = (response: Reply<unknown>) =>
    Object.fromEntries((response.body.error?.details ?? []).map((d) => [d.path, d.message]));

  async function ok<T>(response: Promise<Reply<T>>, status = 200) {
    const settled = await response;
    expect(settled.status, JSON.stringify(settled.body)).toBe(status);
    return settled.body.data;
  }
  const created = <T>(browser: Browser, path: string, body: object) =>
    ok<T>(browser.post(path, body), 201);

  /** A money-moving request, with a fresh key unless one is given. */
  const keyed = (browser: Browser, path: string, body: object, key: string = randomUUID()) =>
    browser.post(path, body, { 'Idempotency-Key': key }) as Promise<Reply<never>>;
  const pay = (browser: Browser, body: object, key?: string) =>
    keyed(browser, '/payments', body, key) as Promise<Reply<PaymentInfo>>;
  const refund = (browser: Browser, body: object, key?: string) =>
    keyed(browser, '/refunds', body, key) as Promise<Reply<RefundInfo>>;
  const finance = (browser: Browser, bookingId: string) =>
    ok<BookingFinance>(browser.get(`/bookings/${bookingId}/finance`));

  /** The trial balance, checked to balance, as account code → natural balance. */
  async function balances(browser: Browser): Promise<Record<string, string>> {
    const trial = await ok<TrialBalance>(browser.get('/finance/trial-balance'));
    expect(trial.balanced, JSON.stringify(trial)).toBe(true);
    expect(trial.totalDebit).toBe(trial.totalCredit);
    return Object.fromEntries(
      trial.accounts
        .filter((account) => account.balance !== '0.00')
        .map((account) => [account.code, account.balance]),
    );
  }

  /** The database's own view: every entry of the tenant balances, line by line. */
  async function everyEntryBalances(tenantId: string) {
    const rows = await t.platform.$queryRaw<{ entry_id: string }[]>`
      SELECT entry_id FROM financial_ledger WHERE tenant_id = ${tenantId}::uuid
       GROUP BY entry_id HAVING sum(debit) <> sum(credit)`;
    expect(rows).toEqual([]);
  }

  async function business(
    name: string,
    settings: { taxRate?: string; handoverPayment?: string; deposit?: string } = {},
  ) {
    const owner = new Browser(t);
    await owner.register(name);
    const tenantId = owner.context!.tenant!.id;
    await t.platform.subscription.update({ where: { tenantId }, data: { extraBranches: 5 } });
    await created(owner, '/branches', { code: 'NORTH', name: 'North branch' });
    const branches: BranchInfo[] = (await owner.get('/branches').expect(200)).body.data;
    const main = branches.find((branch) => branch.isDefault)!;
    const north = branches.find((branch) => branch.code === 'NORTH')!;
    const profile: BusinessProfile = (await owner.get('/business').expect(200)).body.data;
    await owner
      .put('/business', {
        ...profile,
        taxRate: settings.taxRate ?? '0',
        taxInclusive: false,
        handoverPayment: settings.handoverPayment ?? 'NONE',
      })
      .expect(200);
    await owner
      .put('/rental-rules', {
        values: { depositType: 'FIXED', depositValue: settings.deposit ?? '500' },
      })
      .expect(200);
    const customer = await created<CustomerInfo>(owner, '/customers', {
      firstName: 'Carla',
      lastName: unique('Customer'),
      phone: '09171234567',
    });
    const category = await created<CategoryDetail>(owner, '/categories', {
      name: unique('Category'),
      inventoryModel: 'SERIALIZED',
    });
    const car = await created<ProductDetail>(owner, '/products', {
      categoryId: category.id,
      name: unique('Car'),
      inventoryModel: 'SERIALIZED',
    });
    await owner.patch(`/products/${car.id}/status`, { status: 'ACTIVE' }).expect(200);
    await owner
      .put(`/products/${car.id}/rates`, {
        rates: [
          { unit: 'HOUR', amount: '100' },
          { unit: 'DAY', amount: '1000' },
        ],
      })
      .expect(200);
    for (const branch of [main, main, main, north]) {
      await created(owner, '/assets', {
        productId: car.id,
        branchId: branch.id,
        assetTag: unique('TAG').toUpperCase(),
      });
    }
    /** A confirmed two-day booking: 2,000.00 before tax, plus the deposit. */
    const book = async (browser: Browser = owner, branchId = main.id) => {
      const booking = await created<BookingDetail>(browser, '/bookings', {
        customerId: customer.id,
        branchId,
        startsAt: at('2027-03-01', '09:00'),
        endsAt: at('2027-03-03', '09:00'),
        items: [{ productId: car.id }],
      });
      return ok<BookingDetail>(browser.post(`/bookings/${booking.id}/confirm`, {}));
    };
    return { owner, tenantId, main, north, customer, car, book };
  }

  const webhook = (
    body: object | string,
    options: { signature?: string; provider?: string } = {},
  ) => {
    const raw = typeof body === 'string' ? body : JSON.stringify(body);
    return request(t.app.getHttpServer())
      .post(`/api/v1/webhooks/payments/${options.provider ?? 'sandbox'}`)
      .set('Content-Type', 'application/json')
      .set(SANDBOX_SIGNATURE_HEADER, options.signature ?? signSandboxPayload(WEBHOOK_SECRET, raw))
      .send(raw);
  };

  // -------------------------------------------------------------------------
  describe('taking money', () => {
    it('splits a cash payment into income, tax and deposit held, in one balanced entry', async () => {
      const { owner, tenantId, book } = await business('Cash Rentals', { taxRate: '12' });
      const booking = await book();
      expect([booking.rentalCharges, booking.depositAmount]).toEqual(['2240.00', '500.00']);

      const before = await finance(owner, booking.id);
      expect(before).toMatchObject({
        charges: { due: '2240.00', paid: '0.00', outstanding: '2240.00' },
        deposit: { required: '500.00', held: '0.00', outstanding: '500.00' },
        totalOutstanding: '2740.00',
        actions: ['record_payment'],
      });

      // Left to itself, money goes to the rental charges first, then the deposit.
      const payment = await ok(
        pay(owner, { bookingId: booking.id, method: 'CASH', amount: '2740' }),
        201,
      );
      expect(payment).toMatchObject({
        status: 'SUCCEEDED',
        amount: '2740.00',
        provider: 'manual',
        actions: ['refund', 'receipt'],
      });
      expect(payment.allocations.map((part) => [part.targetType, part.amount])).toEqual([
        ['BOOKING', '2240.00'],
        ['DEPOSIT', '500.00'],
      ]);

      expect(await balances(owner)).toEqual({
        '1000': '2740.00', // cash
        '2000': '500.00', // deposits held: a liability
        '2100': '240.00', // tax collected
        '4000': '2000.00', // rental revenue: the deposit is not in it
      });
      await everyEntryBalances(tenantId);
      expect(await finance(owner, booking.id)).toMatchObject({
        charges: { paid: '2240.00', outstanding: '0.00' },
        deposit: { collected: '500.00', held: '500.00', outstanding: '0.00' },
        totalOutstanding: '0.00',
      });
      const entries = await ok<LedgerEntryInfo[]>(owner.get('/finance/ledger'));
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        sourceType: 'PAYMENT',
        sourceId: payment.id,
        booking: { id: booking.id },
      });
    });

    it('keeps tax exact across part payments', async () => {
      const { owner, book } = await business('Instalment Rentals', { taxRate: '12', deposit: '0' });
      const booking = await book();
      for (const amount of ['746.67', '746.67', '746.66']) {
        await ok(pay(owner, { bookingId: booking.id, method: 'CASH', amount }), 201);
      }
      expect(await balances(owner)).toEqual({
        '1000': '2240.00',
        '2100': '240.00',
        '4000': '2000.00',
      });
    });

    it('never takes more than is owed, even when two people take payment at once', async () => {
      const { owner, tenantId, book } = await business('Overpay Rentals');
      const booking = await book();

      const tooMuch = await pay(owner, {
        bookingId: booking.id,
        method: 'CASH',
        amount: '2500.01',
      });
      expect(tooMuch.status).toBe(422);
      expect(detailsOf(tooMuch).amount).toContain('2500.00');
      const wrongPart = await pay(owner, {
        bookingId: booking.id,
        method: 'CASH',
        amount: '600',
        allocations: [{ targetType: 'DEPOSIT', amount: '600' }],
      });
      expect(detailsOf(wrongPart)).toHaveProperty('allocations.0.amount');

      const attempts = await Promise.all(
        Array.from({ length: 6 }, () =>
          pay(owner, { bookingId: booking.id, method: 'CASH', amount: '2500' }),
        ),
      );
      expect(attempts.map((each) => each.status).sort()).toEqual([201, 422, 422, 422, 422, 422]);
      expect(await t.platform.payment.count({ where: { tenantId } })).toBe(1);
      expect((await balances(owner))['1000']).toBe('2500.00');
      expect(
        (await pay(owner, { bookingId: booking.id, method: 'CASH', amount: '1' })).status,
      ).toBe(422);
    });

    it('does nothing new when a request is sent again', async () => {
      const { owner, tenantId, book } = await business('Replay Rentals');
      const booking = await book();
      const body = { bookingId: booking.id, method: 'CASH', amount: '1000' };

      const missing = await owner.post('/payments', body);
      expect([missing.status, missing.body.error.code]).toEqual([400, 'IDEMPOTENCY_KEY_REQUIRED']);
      expect((await pay(owner, body, 'short')).status).toBe(422);

      const key = randomUUID();
      const first = await ok(pay(owner, body, key), 201);
      const again = await ok(pay(owner, body, key), 201);
      expect(again.id).toBe(first.id);
      // The same key with different content is a mistake, not a retry.
      const changed = await pay(owner, { ...body, amount: '999' }, key);
      expect([changed.status, changed.body.error?.code]).toEqual([422, 'IDEMPOTENCY_KEY_REUSED']);

      // A burst of the same request, as a flaky connection would send it.
      const burstKey = randomUUID();
      const burst = await Promise.all(
        Array.from({ length: 5 }, () => pay(owner, { ...body, amount: '200' }, burstKey)),
      );
      expect(burst.map((each) => each.status)).toEqual([201, 201, 201, 201, 201]);
      expect(new Set(burst.map((each) => each.body.data.id)).size).toBe(1);

      expect(await t.platform.payment.count({ where: { tenantId } })).toBe(2);
      expect(await balances(owner)).toEqual({ '1000': '1200.00', '4000': '1200.00' });
      const entries = await t.platform.ledgerLine.findMany({
        where: { tenantId },
        distinct: ['entryId'],
      });
      expect(entries).toHaveLength(2);
    });

    it('holds a bank transfer out of the books until someone verifies it', async () => {
      const { owner, tenantId, book } = await business('Transfer Rentals');
      const booking = await book();
      const cashier = (await inviteAndAccept(t, owner, 'CASHIER')).browser;
      const accountant = (await inviteAndAccept(t, owner, 'ACCOUNTANT')).browser;
      const staff = (await inviteAndAccept(t, owner, 'STAFF')).browser;

      // Staff can look, but not take money.
      expect((await staff.get(`/bookings/${booking.id}/finance`)).status).toBe(200);
      expect(
        (await pay(staff, { bookingId: booking.id, method: 'CASH', amount: '10' })).status,
      ).toBe(403);
      // A cashier cannot vouch for a transfer they recorded.
      const transfer = { bookingId: booking.id, method: 'BANK_TRANSFER', amount: '2500' };
      expect((await pay(cashier, { ...transfer, verified: true })).status).toBe(403);

      const pending = await ok(pay(cashier, { ...transfer, reference: 'BDO-778' }), 201);
      expect(pending).toMatchObject({ status: 'PENDING', receivedAt: null, actions: [] });
      expect(await balances(owner)).toEqual({});
      expect(await finance(owner, booking.id)).toMatchObject({
        pendingPayments: '2500.00',
        totalOutstanding: '2500.00',
        deposit: { held: '0.00' },
      });
      expect((await cashier.post(`/payments/${pending.id}/verify`, {})).status).toBe(403);
      expect((await cashier.post(`/payments/${pending.id}/receipt`, {})).status).toBe(409);

      const verified = await ok<PaymentInfo>(
        accountant.post(`/payments/${pending.id}/verify`, { reference: 'BDO-778-OK' }),
      );
      expect(verified).toMatchObject({ status: 'SUCCEEDED', reference: 'BDO-778-OK' });
      expect(verified.verifiedBy).not.toBeNull();
      expect(await balances(owner)).toEqual({
        '1010': '2500.00',
        '2000': '500.00',
        '4000': '2000.00',
      });
      // Verifying twice changes nothing.
      expect((await accountant.post(`/payments/${pending.id}/verify`, {})).status).toBe(409);
      expect(
        (await accountant.post(`/payments/${pending.id}/reject`, { reason: 'Oops' })).status,
      ).toBe(409);
      expect(await t.platform.ledgerLine.count({ where: { tenantId } })).toBe(3);

      // A transfer that never arrived is rejected and leaves no trace in the books.
      const second = await book();
      const ghost = await ok(
        pay(cashier, { bookingId: second.id, method: 'E_WALLET', amount: '300' }),
        201,
      );
      const rejected = await ok<PaymentInfo>(
        accountant.post(`/payments/${ghost.id}/reject`, { reason: 'Not on the statement' }),
      );
      expect(rejected).toMatchObject({ status: 'FAILED', failureReason: 'Not on the statement' });
      expect((await finance(owner, second.id)).pendingPayments).toBe('0.00');

      // A transfer that is confirmed after the booking was paid another way is refused.
      const late = await ok(
        pay(cashier, { bookingId: second.id, method: 'BANK_TRANSFER', amount: '2500' }),
        201,
      );
      await ok(pay(cashier, { bookingId: second.id, method: 'CASH', amount: '2500' }), 201);
      expect((await accountant.post(`/payments/${late.id}/verify`, {})).status).toBe(409);
      await everyEntryBalances(tenantId);
    });
  });

  // -------------------------------------------------------------------------
  describe('hand-over, deposits, and refunds', () => {
    it('asks for payment before hand-over, then follows a deposit to its end', async () => {
      const { owner, tenantId, book } = await business('Lifecycle Rentals', {
        handoverPayment: 'FULL',
      });
      const staff = (await inviteAndAccept(t, owner, 'STAFF')).browser;
      const cashier = (await inviteAndAccept(t, owner, 'CASHIER')).browser;
      const booking = await book();

      const ready = await ok<CheckOutReadiness>(owner.get(`/bookings/${booking.id}/check-out`));
      expect(ready.problems).toEqual([]);
      expect(ready.paymentProblems).toEqual([
        'PHP 2000.00 of the rental charges has not been paid.',
        'PHP 500.00 of the security deposit has not been collected.',
      ]);
      const out = { bookingId: booking.id, withoutContract: true };
      const refused = await owner.post('/rentals', out);
      expect([refused.status, refused.body.error.code]).toEqual([409, 'NOT_READY']);
      expect((await staff.post('/rentals', { ...out, withoutPayment: true })).status).toBe(403);

      await ok(pay(owner, { bookingId: booking.id, method: 'CASH', amount: '2500' }), 201);
      const rental = await created<RentalDetail>(owner, '/rentals', out);

      // Damage and a delivery fee come up during the rental.
      await ok(
        owner.post(`/rentals/${rental.id}/charges`, {
          type: 'DAMAGE',
          description: 'Scratched door',
          amount: '300',
        }),
        201,
      );
      await ok(
        owner.post(`/rentals/${rental.id}/charges`, {
          type: 'SERVICE',
          description: 'Delivery',
          amount: '150',
        }),
        201,
      );
      let money = await finance(owner, booking.id);
      const damage = money.extraCharges.find((charge) => charge.type === 'DAMAGE')!;
      const late = money.extraCharges.find((charge) => charge.type === 'SERVICE')!;
      expect(money.totalOutstanding).toBe('450.00');
      expect(money.actions).toEqual(['record_payment', 'deduct_deposit', 'refund']);
      // Until something is deducted, the whole deposit is owed back and none of it is income.
      expect(await balances(owner)).toEqual({
        '1000': '2500.00',
        '2000': '500.00',
        '4000': '2000.00',
      });

      // Only someone trusted with refunds may touch the deposit.
      const deduct = { amount: '300', chargeId: damage.id, reason: 'Damage on return' };
      expect((await keyed(cashier, `/bookings/${booking.id}/deposit/deduct`, deduct)).status).toBe(
        403,
      );
      const tooMuch = await keyed(owner, `/bookings/${booking.id}/deposit/deduct`, {
        ...deduct,
        amount: '300.01',
      });
      expect(detailsOf(tooMuch)).toHaveProperty('amount');

      const key = randomUUID();
      await ok(keyed(owner, `/bookings/${booking.id}/deposit/deduct`, deduct, key));
      // Sent again: no second deduction.
      money = await ok<BookingFinance>(
        keyed(owner, `/bookings/${booking.id}/deposit/deduct`, deduct, key),
      );
      expect(money.deposit).toMatchObject({
        collected: '500.00',
        deducted: '300.00',
        held: '200.00',
      });
      expect(money.extraCharges.find((charge) => charge.id === damage.id)).toMatchObject({
        paid: '300.00',
        outstanding: '0.00',
      });
      // The deducted part, and only that part, has become income.
      expect(await balances(owner)).toEqual({
        '1000': '2500.00',
        '2000': '200.00',
        '4000': '2000.00',
        '4200': '300.00',
      });

      // A charge that money has gone towards cannot simply be waived.
      expect(
        (await owner.post(`/rentals/${rental.id}/charges/${damage.id}/waive`, { reason: 'Kind' }))
          .status,
      ).toBe(409);

      // The delivery fee is paid in cash; the rest of the deposit goes back.
      await ok(
        pay(cashier, {
          bookingId: booking.id,
          method: 'CASH',
          amount: '150',
          allocations: [{ targetType: 'CHARGE', chargeId: late.id, amount: '150' }],
        }),
        201,
      );
      const depositBack = {
        bookingId: booking.id,
        targetType: 'DEPOSIT',
        amount: '200',
        method: 'CASH',
        reason: 'Returned in order',
      };
      expect((await refund(cashier, depositBack)).status).toBe(403);
      expect(detailsOf(await refund(owner, { ...depositBack, amount: '200.01' }))).toHaveProperty(
        'amount',
      );
      const refundKey = randomUUID();
      const back = await ok(refund(owner, depositBack, refundKey), 201);
      expect((await ok(refund(owner, depositBack, refundKey), 201)).id).toBe(back.id);
      expect(back).toMatchObject({ status: 'SUCCEEDED', targetType: 'DEPOSIT', amount: '200.00' });
      expect((await refund(owner, { ...depositBack, amount: '0.01' })).status).toBe(422);

      money = await finance(owner, booking.id);
      expect(money.deposit).toMatchObject({
        collected: '500.00',
        deducted: '300.00',
        refunded: '200.00',
        held: '0.00',
      });
      expect(money.depositMovements.map((each) => each.type)).toEqual([
        'REFUNDED',
        'DEDUCTED',
        'COLLECTED',
      ]);
      expect(await balances(owner)).toEqual({
        '1000': '2450.00', // 2,500 + 150 − 200
        '4000': '2000.00',
        '4200': '300.00',
        '4300': '150.00',
      });
      await everyEntryBalances(tenantId);
      expect(await t.platform.depositMovement.count({ where: { tenantId } })).toBe(3);
    });

    it('lets a manager hand over before payment, and says so in the audit trail', async () => {
      const { owner, tenantId, book } = await business('Override Rentals', {
        handoverPayment: 'DEPOSIT',
      });
      const booking = await book();
      const ready = await ok<CheckOutReadiness>(owner.get(`/bookings/${booking.id}/check-out`));
      // Under this rule only the deposit is asked for first.
      expect(ready.paymentProblems).toEqual([
        'PHP 500.00 of the security deposit has not been collected.',
      ]);
      await created<RentalDetail>(owner, '/rentals', {
        bookingId: booking.id,
        withoutContract: true,
        withoutPayment: true,
      });
      const audit = await t.platform.auditLog.findFirstOrThrow({
        where: { tenantId, action: 'rental.checked_out' },
      });
      expect(audit.metadata).toMatchObject({ withoutPayment: true });
    });

    it('refunds part of a payment, reversing income and tax, never beyond what it paid', async () => {
      const { owner, tenantId, book } = await business('Refund Rentals', { taxRate: '12' });
      await owner
        .put('/rental-rules', {
          values: {
            depositType: 'FIXED',
            depositValue: '500',
            cancellationTiers: [{ hoursBefore: 24, refundPercent: 50 }],
          },
        })
        .expect(200);
      const booking = await book();
      const payment = await ok(
        pay(owner, { bookingId: booking.id, method: 'CASH', amount: '2740' }),
        201,
      );
      await ok(owner.post(`/bookings/${booking.id}/cancel`, { reason: 'Changed plans' }));

      let money = await finance(owner, booking.id);
      // Cancelling moves no money by itself; it says what the terms would give back.
      expect(money.cancellation).toEqual({ refundPercent: 50, suggestedRefund: '1120.00' });
      expect(money.charges).toEqual({ due: '2240.00', paid: '2240.00', outstanding: '0.00' });
      expect(money.totalOutstanding).toBe('0.00');
      expect(money.actions).toEqual(['refund']);

      const base = {
        bookingId: booking.id,
        paymentId: payment.id,
        targetType: 'BOOKING',
        reason: 'Cancelled in time',
      };
      const back = await ok(refund(owner, { ...base, amount: '1120' }), 201);
      expect(back).toMatchObject({ status: 'SUCCEEDED', method: 'CASH', paymentId: payment.id });
      expect(await balances(owner)).toEqual({
        '1000': '1620.00',
        '2000': '500.00',
        '2100': '120.00',
        '4000': '1000.00',
      });
      // Only what that payment put towards the charges can come back from it.
      expect(detailsOf(await refund(owner, { ...base, amount: '1120.01' })).amount).toContain(
        '1120.00',
      );
      expect((await refund(owner, { ...base, amount: '10', paymentId: randomUUID() })).status).toBe(
        422,
      );
      await ok(refund(owner, { ...base, amount: '1120' }), 201);
      await ok(
        refund(owner, {
          bookingId: booking.id,
          paymentId: payment.id,
          targetType: 'DEPOSIT',
          amount: '500',
          reason: 'Cancelled',
        }),
        201,
      );

      money = await finance(owner, booking.id);
      expect(money.charges).toEqual({ due: '0.00', paid: '0.00', outstanding: '0.00' });
      expect(money.payments[0]).toMatchObject({ refundedAmount: '2740.00', actions: ['receipt'] });
      expect(money.actions).toEqual([]);
      // Everything given back: the books are back to nothing, to the centavo.
      expect(await balances(owner)).toEqual({});
      await everyEntryBalances(tenantId);
      // No more money is taken for a cancelled booking.
      expect(
        (await pay(owner, { bookingId: booking.id, method: 'CASH', amount: '1' })).status,
      ).toBe(409);
    });
  });

  // -------------------------------------------------------------------------
  describe('online payments and gateway notifications', () => {
    async function online(name: string) {
      const made = await business(name);
      const booking = await made.book();
      const payment = await ok(
        pay(made.owner, { bookingId: booking.id, method: 'ONLINE', amount: '2500' }),
        201,
      );
      const row = await t.platform.payment.findUniqueOrThrow({ where: { id: payment.id } });
      const event = (type: string, data: object = {}) => ({
        id: `evt_${randomUUID()}`,
        type,
        data: { reference: row.providerRef, amount: '2500.00', currency: 'PHP', ...data },
      });
      return { ...made, booking, payment, event };
    }

    it('counts an online payment only when a signed notification says so, and only once', async () => {
      const { owner, tenantId, booking, payment, event } = await online('Online Rentals');
      expect(payment).toMatchObject({ status: 'PENDING', provider: 'sandbox', actions: [] });
      expect((await ok(owner.get('/payments/config'))) as object).toEqual({
        onlineProvider: 'sandbox',
        onlineIsSandbox: true,
      });
      expect((await owner.post(`/payments/${payment.id}/verify`, {})).status).toBe(409);
      expect(await balances(owner)).toEqual({});

      const succeeded = event('payment.succeeded');
      // Unsigned, wrongly signed, altered, or stale: refused, and nothing changes.
      const body = JSON.stringify(succeeded);
      const forged = [
        await webhook(succeeded, { signature: '' }),
        await webhook(succeeded, {
          signature: signSandboxPayload('not-the-secret-not-the-secret-000000', body),
        }),
        await webhook(body.replace('2500.00', '2500.0'), {
          signature: signSandboxPayload(WEBHOOK_SECRET, body),
        }),
        await webhook(succeeded, {
          signature: signSandboxPayload(WEBHOOK_SECRET, body, new Date(Date.now() - 3_600_000)),
        }),
      ];
      expect(forged.map((each) => [each.status, each.body.error.code])).toEqual(
        Array.from({ length: 4 }, () => [401, 'INVALID_SIGNATURE']),
      );
      expect((await webhook(succeeded, { provider: 'stripe' })).status).toBe(404);
      expect(await t.platform.webhookEvent.count({ where: { eventId: succeeded.id } })).toBe(0);
      expect((await finance(owner, booking.id)).pendingPayments).toBe('2500.00');

      // The gateway's figures must match the record.
      const wrong = await webhook(event('payment.succeeded', { amount: '25.00' }));
      expect(wrong.body.data).toEqual({ received: true, outcome: 'FAILED' });
      expect((await ok<PaymentInfo>(owner.get(`/payments/${payment.id}`))).status).toBe('PENDING');

      const first = await webhook(succeeded);
      expect([first.status, first.body.data.outcome]).toEqual([200, 'PROCESSED']);
      // Gateways deliver more than once. The same notification, again and at once:
      const replays = await Promise.all([
        webhook(succeeded),
        webhook(succeeded),
        webhook(succeeded),
      ]);
      expect(replays.map((each) => each.body.data.outcome)).toEqual([
        'DUPLICATE',
        'DUPLICATE',
        'DUPLICATE',
      ]);
      // A second notification about the same payment under a new id.
      expect((await webhook(event('payment.succeeded'))).body.data.outcome).toBe('IGNORED');
      expect((await webhook(event('payment.failed'))).body.data.outcome).toBe('IGNORED');
      expect((await webhook(event('payout.paid'))).body.data.outcome).toBe('IGNORED');

      const settled = await ok<PaymentInfo>(owner.get(`/payments/${payment.id}`));
      expect(settled).toMatchObject({ status: 'SUCCEEDED', method: 'ONLINE' });
      expect(await balances(owner)).toEqual({
        '1030': '2500.00', // with the gateway until it pays out
        '2000': '500.00',
        '4000': '2000.00',
      });
      expect(
        (await t.platform.ledgerLine.findMany({ where: { tenantId }, distinct: ['entryId'] }))
          .length,
      ).toBe(1);
      expect(await t.platform.depositMovement.count({ where: { tenantId } })).toBe(1);
      const logged = await t.platform.webhookEvent.findFirstOrThrow({
        where: { eventId: succeeded.id },
      });
      expect(logged).toMatchObject({ tenantId, outcome: 'PROCESSED' });

      // A refund of an online payment goes back through the gateway.
      const back = await ok(
        refund(owner, {
          bookingId: booking.id,
          paymentId: payment.id,
          targetType: 'DEPOSIT',
          amount: '500',
          reason: 'Returned in order',
        }),
        201,
      );
      expect(back).toMatchObject({ status: 'SUCCEEDED', method: 'ONLINE' });
      expect(await balances(owner)).toEqual({ '1030': '2000.00', '4000': '2000.00' });
      await everyEntryBalances(tenantId);
    });

    it('marks an online payment failed when the gateway says so', async () => {
      const { owner, booking, payment, event } = await online('Declined Rentals');
      const failed = event('payment.failed', { reason: 'Insufficient funds' });
      expect((await webhook(failed)).body.data.outcome).toBe('PROCESSED');
      expect((await webhook(failed)).body.data.outcome).toBe('DUPLICATE');
      expect(await ok<PaymentInfo>(owner.get(`/payments/${payment.id}`))).toMatchObject({
        status: 'FAILED',
        failureReason: 'Insufficient funds',
      });
      // A success arriving afterwards cannot bring it back.
      expect((await webhook(event('payment.succeeded'))).body.data.outcome).toBe('IGNORED');
      expect(await balances(owner)).toEqual({});
      expect((await finance(owner, booking.id)).totalOutstanding).toBe('2500.00');
    });
  });

  // -------------------------------------------------------------------------
  describe('receipts and reports', () => {
    it('numbers receipts in order and keeps them behind payment access', async () => {
      const { owner, book } = await business('Receipt Rentals');
      const staff = (await inviteAndAccept(t, owner, 'STAFF')).browser;
      const manager = (await inviteAndAccept(t, owner, 'INVENTORY_MANAGER')).browser;
      const booking = await book();
      const first = await ok(
        pay(owner, { bookingId: booking.id, method: 'CASH', amount: '1000' }),
        201,
      );
      const second = await ok(
        pay(owner, { bookingId: booking.id, method: 'CASH', amount: '500' }),
        201,
      );

      // Staff may open a receipt that exists, but only those who take payments issue one.
      expect((await staff.post(`/payments/${first.id}/receipt`, {})).status).toBe(403);
      const receipt = await ok<ReceiptInfo>(owner.post(`/payments/${first.id}/receipt`, {}));
      expect(receipt.number).toBe('R-000001');
      expect(await ok<ReceiptInfo>(owner.post(`/payments/${first.id}/receipt`, {}))).toEqual(
        receipt,
      );
      expect(await ok<ReceiptInfo>(staff.post(`/payments/${first.id}/receipt`, {}))).toEqual(
        receipt,
      );
      expect((await ok<ReceiptInfo>(owner.post(`/payments/${second.id}/receipt`, {}))).number).toBe(
        'R-000002',
      );

      const link = await ok<DownloadLink>(staff.get(`/documents/${receipt.documentId}/download`));
      expect(link.fileName).toBe('receipt-R-000001.pdf');
      const file = await fetch(link.url);
      expect(file.status).toBe(200);
      expect(
        Buffer.from(await file.arrayBuffer())
          .subarray(0, 5)
          .toString(),
      ).toBe('%PDF-');

      // Someone who sees bookings but not payments does not see receipts at all.
      expect((await manager.get(`/documents/${receipt.documentId}/download`)).status).toBe(404);
      const listed = await ok<DocumentInfo[]>(manager.get(`/documents?bookingId=${booking.id}`));
      expect(listed.filter((each) => each.kind === 'RECEIPT')).toEqual([]);
      expect(
        (await ok<DocumentInfo[]>(owner.get(`/documents?bookingId=${booking.id}`))).filter(
          (each) => each.kind === 'RECEIPT',
        ),
      ).toHaveLength(2);
      expect((await owner.delete(`/documents/${receipt.documentId}`)).status).toBe(409);
    });

    it('reports collections, income, deposits and what is owed from the records', async () => {
      const { owner, main, north, book } = await business('Report Rentals', { taxRate: '12' });
      const paid = await book();
      const partly = await book();
      const northBooking = await book(owner, north.id);
      await ok(pay(owner, { bookingId: paid.id, method: 'CASH', amount: '2740' }), 201);
      await ok(
        pay(owner, {
          bookingId: partly.id,
          method: 'BANK_TRANSFER',
          amount: '1000',
          verified: true,
        }),
        201,
      );
      await ok(pay(owner, { bookingId: northBooking.id, method: 'CASH', amount: '2740' }), 201);
      await ok(
        refund(owner, {
          bookingId: northBooking.id,
          targetType: 'DEPOSIT',
          amount: '100',
          method: 'CASH',
          reason: 'Goodwill',
        }),
        201,
      );

      const range = `from=${today()}&to=${today()}`;
      const summary = await ok<FinanceSummary>(owner.get(`/finance/summary?${range}`));
      expect(summary.collections).toMatchObject({
        total: '6480.00',
        byMethod: [
          { method: 'BANK_TRANSFER', amount: '1000.00', count: 1 },
          { method: 'CASH', amount: '5480.00', count: 2 },
        ],
        byDay: [{ date: today(), amount: '6480.00' }],
      });
      expect(summary.refunds).toEqual({ total: '100.00', count: 1 });
      // 2,240 + 1,000 + 2,240 of rental charges paid, of which 12/112 is tax.
      expect(summary.revenue).toMatchObject({ rental: '4892.86', total: '4892.86' });
      expect(summary.taxCollected).toBe('587.14');
      expect(summary.deposits).toEqual({
        collected: '1000.00',
        deducted: '0.00',
        refunded: '100.00',
        heldNow: '900.00',
      });
      // Owed: 1,240 of charges + 500 deposit on one; 100 of deposit again on the other.
      expect(summary.outstanding).toEqual({ total: '1840.00', bookings: 2 });
      const owed = await ok<OutstandingRow[]>(owner.get('/finance/outstanding'));
      expect(
        owed.map((row) => [row.booking.id, row.charges, row.deposit, row.total]).sort(),
      ).toEqual(
        [
          [partly.id, '1240.00', '500.00', '1740.00'],
          [northBooking.id, '0.00', '100.00', '100.00'],
        ].sort(),
      );
      // The list agrees with each booking's own figures.
      for (const row of owed) {
        expect((await finance(owner, row.booking.id)).totalOutstanding).toBe(row.total);
      }

      const mainOnly = await ok<FinanceSummary>(
        owner.get(`/finance/summary?${range}&branchId=${main.id}`),
      );
      expect(mainOnly.collections.total).toBe('3740.00');
      expect(mainOnly.deposits.heldNow).toBe('500.00');
      expect(mainOnly.outstanding).toEqual({ total: '1740.00', bookings: 1 });

      expect((await owner.get('/finance/summary?from=2026-12-31&to=2026-12-01')).status).toBe(422);
      const cash = await ok<LedgerEntryInfo[]>(owner.get('/finance/ledger?accountCode=1000'));
      expect(cash.map((entry) => entry.sourceType).sort()).toEqual([
        'PAYMENT',
        'PAYMENT',
        'REFUND',
      ]);
      expect(
        await ok<LedgerEntryInfo[]>(owner.get(`/finance/ledger?bookingId=${partly.id}`)),
      ).toHaveLength(1);
      expect((await ok<PaymentInfo[]>(owner.get(`/payments?method=CASH&${range}`))).length).toBe(2);
      expect((await ok<RefundInfo[]>(owner.get('/refunds'))).length).toBe(1);

      // Reports are for those trusted with the books.
      const cashier = (await inviteAndAccept(t, owner, 'CASHIER')).browser;
      const accountant = (await inviteAndAccept(t, owner, 'ACCOUNTANT')).browser;
      expect((await cashier.get(`/finance/summary?${range}`)).status).toBe(403);
      expect((await cashier.get('/finance/ledger')).status).toBe(403);
      expect((await accountant.get(`/finance/summary?${range}`)).status).toBe(200);
    });
  });

  // -------------------------------------------------------------------------
  describe('isolation and permanence', () => {
    it('keeps a member to their branches', async () => {
      const { owner, main, north, book } = await business('Branch Money Rentals');
      const mainBooking = await book();
      const northBooking = await book(owner, north.id);
      const mainPayment = await ok(
        pay(owner, { bookingId: mainBooking.id, method: 'CASH', amount: '2500' }),
        201,
      );
      await ok(pay(owner, { bookingId: northBooking.id, method: 'CASH', amount: '1000' }), 201);

      const manager = await inviteAndAccept(t, owner, 'BRANCH_MANAGER');
      await owner
        .put(`/members/${manager.membershipId}/branches`, { branchIds: [north.id] })
        .expect(200);
      const browser = manager.browser;
      await browser.me();

      expect((await browser.get(`/bookings/${mainBooking.id}/finance`)).status).toBe(404);
      expect((await browser.get(`/payments/${mainPayment.id}`)).status).toBe(404);
      expect((await browser.post(`/payments/${mainPayment.id}/receipt`, {})).status).toBe(404);
      expect(
        (await pay(browser, { bookingId: mainBooking.id, method: 'CASH', amount: '1' })).status,
      ).toBe(404);
      expect(
        (
          await refund(browser, {
            bookingId: mainBooking.id,
            paymentId: mainPayment.id,
            targetType: 'BOOKING',
            amount: '1',
            reason: 'Not mine',
          })
        ).status,
      ).toBe(404);
      const seen = await ok<PaymentInfo[]>(browser.get('/payments'));
      expect(seen.map((each) => each.booking.id)).toEqual([northBooking.id]);
      // Their books are their branch's books, and still balance.
      expect(await balances(browser)).toEqual({ '1000': '1000.00', '4000': '1000.00' });
      const summary = await ok<FinanceSummary>(
        browser.get(`/finance/summary?from=${today()}&to=${today()}&branchId=${main.id}`),
      );
      expect(summary.collections.total).toBe('0.00');
    });

    it('keeps each business to its own money, and the books unchangeable', async () => {
      const a = await business('Money A Rentals');
      const b = await business('Money B Rentals');
      const booking = await a.book();
      const payment = await ok(
        pay(a.owner, { bookingId: booking.id, method: 'CASH', amount: '2500' }),
        201,
      );

      expect((await b.owner.get(`/bookings/${booking.id}/finance`)).status).toBe(404);
      expect((await b.owner.get(`/payments/${payment.id}`)).status).toBe(404);
      expect((await b.owner.post(`/payments/${payment.id}/receipt`, {})).status).toBe(404);
      expect(
        (await pay(b.owner, { bookingId: booking.id, method: 'CASH', amount: '1' })).status,
      ).toBe(404);
      expect(
        (
          await refund(b.owner, {
            bookingId: booking.id,
            paymentId: payment.id,
            targetType: 'BOOKING',
            amount: '1',
            reason: 'Not mine',
          })
        ).status,
      ).toBe(404);
      expect(await ok<PaymentInfo[]>(b.owner.get('/payments'))).toEqual([]);
      expect(await balances(b.owner)).toEqual({});
      // One business's idempotency key means nothing to another.
      const shared = randomUUID();
      const bBooking = await b.book();
      await ok(
        pay(a.owner, { bookingId: (await a.book()).id, method: 'CASH', amount: '5' }, shared),
        201,
      );
      await ok(pay(b.owner, { bookingId: bBooking.id, method: 'CASH', amount: '7' }, shared), 201);

      // Row-level security holds on its own.
      const seen = await t.appDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${b.tenantId}, true)`;
        const where = { where: { tenantId: a.tenantId } };
        return [
          await tx.payment.count(where),
          await tx.paymentAllocation.count(where),
          await tx.depositMovement.count(where),
          await tx.refund.count(where),
          await tx.ledgerAccount.count(where),
          await tx.ledgerLine.count(where),
          await tx.receipt.count(where),
          await tx.idempotencyKey.count(where),
        ];
      });
      expect(seen).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
      // The application's own connection cannot read gateway notifications at all.
      await expect(t.appDb.webhookEvent.count()).rejects.toThrow();

      // History cannot be rewritten, even by the connection that bypasses row-level security.
      const line = await t.platform.ledgerLine.findFirstOrThrow({
        where: { tenantId: a.tenantId },
      });
      const where = { where: { id: line.id } };
      await expect(
        t.platform.ledgerLine.update({ ...where, data: { description: 'Edited' } }),
      ).rejects.toThrow();
      await expect(t.platform.ledgerLine.delete(where)).rejects.toThrow();
      await expect(
        t.platform.depositMovement.deleteMany({ where: { tenantId: a.tenantId } }),
      ).rejects.toThrow();
      await expect(
        t.platform.payment.update({ where: { id: payment.id }, data: { amount: '1' } }),
      ).rejects.toThrow();
      await expect(
        t.platform.payment.update({ where: { id: payment.id }, data: { status: 'FAILED' } }),
      ).rejects.toThrow();
      await expect(t.platform.payment.delete({ where: { id: payment.id } })).rejects.toThrow();
      await expect(
        t.platform.paymentAllocation.deleteMany({ where: { paymentId: payment.id } }),
      ).rejects.toThrow();

      // The database itself refuses an entry whose sides differ.
      await expect(
        t.platform.ledgerLine.create({
          data: {
            tenantId: a.tenantId,
            entryId: randomUUID(),
            accountId: line.accountId,
            debit: '10',
            currency: 'PHP',
            sourceType: 'PAYMENT',
            sourceId: payment.id,
            description: 'One-sided',
          },
        }),
      ).rejects.toThrow(/does not balance/);
      await everyEntryBalances(a.tenantId);
      await everyEntryBalances(b.tenantId);
    });
  });
  describe('removing an unpaid trial for good', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const purge = async (tenantId: string): Promise<boolean> =>
      (
        await t.platform.$queryRaw<{ purged: boolean }[]>`
          SELECT purge_unpaid_trial_tenant(${tenantId}::uuid) AS purged`
      )[0]!.purged;
    const archive = (tenantId: string, daysAgo: number) =>
      t.platform.tenant.update({
        where: { id: tenantId },
        data: { status: 'ARCHIVED', archivedAt: new Date(Date.now() - daysAgo * DAY) },
      });
    const unpaidTrial = (tenantId: string) =>
      t.platform.subscription.update({
        where: { tenantId },
        data: { status: 'EXPIRED', trialEndsAt: new Date(Date.now() - 40 * DAY) },
      });

    it('removes every record, the files and the sign-in, and touches nobody else', async () => {
      // A business that used its trial fully: money taken, a deposit held, files, subcategories.
      const gone = await business('Purged Trial Rentals', { taxRate: '12' });
      const email = gone.owner.context!.user.email;
      const booking = await gone.book();
      await ok(pay(gone.owner, { bookingId: booking.id, method: 'CASH', amount: '2740' }), 201);
      await created(gone.owner, '/categories/from-template', { templateKey: 'dress' });
      const parent = await created<CategoryDetail>(gone.owner, '/categories', {
        name: unique('Parent'),
        inventoryModel: 'SERIALIZED',
      });
      await created(gone.owner, '/categories', {
        name: unique('Child'),
        inventoryModel: 'SERIALIZED',
        parentId: parent.id,
      });
      const fileKey = `tenants/${gone.tenantId}/store/${randomUUID()}.png`;
      await t.platform.storeImage.create({
        data: {
          tenantId: gone.tenantId,
          kind: 'LOGO',
          storageKey: fileKey,
          fileName: 'logo.png',
          mimeType: 'image/png',
          sizeBytes: 1234,
        },
      });

      // A neighbour that must not be touched.
      const kept = await business('Kept Rentals', { taxRate: '12' });
      const keptBooking = await kept.book();
      await ok(pay(kept.owner, { bookingId: keptBooking.id, method: 'CASH', amount: '2740' }), 201);
      const keptBalances = await balances(kept.owner);
      const keptAudit = await t.platform.auditLog.count({ where: { tenantId: kept.tenantId } });

      const where = { tenantId: gone.tenantId };
      expect(await t.platform.payment.count({ where })).toBe(1);
      expect(await t.platform.ledgerLine.count({ where })).toBeGreaterThan(0);

      // It qualifies only when archived long enough after an unpaid trial.
      expect(await purge(gone.tenantId)).toBe(false); // not archived
      await archive(gone.tenantId, 31);
      expect(await purge(gone.tenantId)).toBe(false); // archived, but not an unpaid trial
      await unpaidTrial(gone.tenantId);
      await archive(gone.tenantId, 5);
      expect(await purge(gone.tenantId)).toBe(false); // not archived long enough
      expect(await t.platform.payment.count({ where })).toBe(1);

      await archive(gone.tenantId, 31);
      expect(await purge(gone.tenantId)).toBe(true);

      // Nothing of the business is left, in the protected tables included.
      expect(await t.platform.tenant.count({ where: { id: gone.tenantId } })).toBe(0);
      for (const count of [
        t.platform.payment.count({ where }),
        t.platform.paymentAllocation.count({ where }),
        t.platform.ledgerLine.count({ where }),
        t.platform.depositMovement.count({ where }),
        t.platform.auditLog.count({ where }),
        t.platform.booking.count({ where }),
        t.platform.rentalCategory.count({ where }),
        t.platform.asset.count({ where }),
        t.platform.customer.count({ where }),
        t.platform.subscription.count({ where }),
        t.platform.tenantMembership.count({ where }),
      ]) {
        expect(await count).toBe(0);
      }
      // One line says it happened, and the file is queued for deletion.
      const record = await t.platform.tenantPurge.findUniqueOrThrow({ where });
      expect(record).toMatchObject({
        name: 'Purged Trial Rentals',
        reason: 'trial_unpaid',
        usersRemoved: 1,
        filesQueued: 1,
      });
      expect(await t.platform.storageDeletion.count({ where: { storageKey: fileKey } })).toBe(1);
      // A second call finds nothing to do.
      expect(await purge(gone.tenantId)).toBe(false);

      // The owner's account went with it: the same address can sign up again.
      expect(await t.platform.user.count({ where: { email } })).toBe(0);
      await new Browser(t).register('Second Try Rentals', email);

      // The neighbour is exactly as it was.
      expect(await balances(kept.owner)).toEqual(keptBalances);
      await everyEntryBalances(kept.tenantId);
      expect(await t.platform.auditLog.count({ where: { tenantId: kept.tenantId } })).toBe(
        keptAudit,
      );
    });

    it('still refuses to delete the records of any other business', async () => {
      const { owner, tenantId, book } = await business('Protected Rentals');
      const booking = await book();
      await ok(pay(owner, { bookingId: booking.id, method: 'CASH', amount: '2500' }), 201);
      await expect(t.platform.payment.deleteMany({ where: { tenantId } })).rejects.toThrow();
      await expect(t.platform.ledgerLine.deleteMany({ where: { tenantId } })).rejects.toThrow();
      await expect(t.platform.auditLog.deleteMany({ where: { tenantId } })).rejects.toThrow();
      // Nor can the platform role mark a business as purged to get round that.
      await expect(
        t.platform.$executeRaw`
          INSERT INTO tenant_purges (tenant_id, slug, name, reason, registered_at, archived_at)
          VALUES (${tenantId}::uuid, 'x', 'x', 'x', now(), now())`,
      ).rejects.toThrow();
      // A paying business is never removed, however long it is archived.
      await t.platform.subscription.update({
        where: { tenantId },
        data: { status: 'CANCELLED', trialEndsAt: null },
      });
      await archive(tenantId, 400);
      expect(await purge(tenantId)).toBe(false);
      expect(await t.platform.payment.count({ where: { tenantId } })).toBe(1);
    });
  });
});
