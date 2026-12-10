import type {
  AddOnInfo,
  BranchInfo,
  BusinessProfile,
  CategoryDetail,
  DiscountCodeInfo,
  EffectiveRentalRules,
  PricingRuleInfo,
  ProductDetail,
  QuoteInfo,
  RateInfo,
  RentalRuleSetInfo,
} from '@rentflow/types';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Browser, bootTestApp, inviteAndAccept, type TestApp } from './harness.js';

let sequence = 0;
const unique = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(sequence += 1)}`;
/** A Manila wall-clock time. 1 March 2027 is a Monday. */
const at = (date: string, time = '00:00') => `${date}T${time}:00+08:00`;

describe('Pricing and rental rules', () => {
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

  /** A fresh business with two branches, one category, one product, and no tax. */
  async function business(name: string, tax: { rate: string; inclusive: boolean } | null = null) {
    const owner = new Browser(t);
    await owner.register(name);
    const tenantId = owner.context!.tenant!.id;
    await t.platform.subscription.update({ where: { tenantId }, data: { extraBranches: 5 } });
    expect((await owner.post('/branches', { code: 'NORTH', name: 'North branch' })).status).toBe(
      201,
    );
    const branches: BranchInfo[] = (await owner.get('/branches').expect(200)).body.data;
    const main = branches.find((branch) => branch.isDefault)!;
    const north = branches.find((branch) => branch.code === 'NORTH')!;
    const profile: BusinessProfile = (await owner.get('/business').expect(200)).body.data;
    await owner
      .put('/business', {
        ...profile,
        taxRate: tax?.rate ?? '0',
        taxInclusive: tax?.inclusive ?? false,
      })
      .expect(200);
    const category = await newCategory(owner, 'Things');
    const product = await newProduct(owner, category.id);
    return { owner, tenantId, main, north, category, product };
  }

  async function newCategory(owner: Browser, name: string, extra: object = {}) {
    const response = await owner.post('/categories', {
      name,
      inventoryModel: 'SERIALIZED',
      ...extra,
    });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body.data as CategoryDetail;
  }

  async function newProduct(owner: Browser, categoryId: string) {
    const response = await owner.post('/products', {
      categoryId,
      name: unique('Product'),
      inventoryModel: 'SERIALIZED',
    });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body.data as ProductDetail;
  }

  async function setRates(owner: Browser, productId: string, rates: object[]) {
    const response = await owner.put(`/products/${productId}/rates`, { rates });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return response.body.data as RateInfo[];
  }

  async function quote(browser: Browser, body: object) {
    const response = await browser.post('/quotes', body);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return response.body.data as QuoteInfo;
  }

  async function created<T>(browser: Browser, path: string, body: object): Promise<T> {
    const response = await browser.post(path, body);
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body.data as T;
  }

  const detailsOf = (response: {
    body: { error?: { details?: { path: string; message: string }[] } };
  }) => Object.fromEntries((response.body.error?.details ?? []).map((d) => [d.path, d.message]));

  const morning = { start: at('2027-03-01', '09:00'), end: at('2027-03-01', '12:00') };

  // -------------------------------------------------------------------------
  describe('rates', () => {
    it('stores a product’s rates and replaces them as a set', async () => {
      const { owner, product, north } = await business('Rate Rentals');
      expect((await owner.get(`/products/${product.id}/rates`).expect(200)).body.data).toEqual([]);

      const first = await setRates(owner, product.id, [
        {
          unit: 'DAY',
          amount: '1000',
          tiers: [
            { fromUnits: 7, amount: '800' },
            { fromUnits: 3, amount: '900.5' },
          ],
        },
        { unit: 'HOUR', amount: '150.00' },
        { unit: 'DAY', amount: '1200', branchId: north.id },
      ]);
      expect(first.map((r) => [r.branch?.name ?? null, r.unit, r.amount])).toEqual([
        [null, 'HOUR', '150.00'],
        [null, 'DAY', '1000.00'],
        ['North branch', 'DAY', '1200.00'],
      ]);
      expect(first[1]!.tiers).toEqual([
        { fromUnits: 3, amount: '900.50' },
        { fromUnits: 7, amount: '800.00' },
      ]);

      const second = await setRates(owner, product.id, [{ unit: 'FIXED', amount: '2500' }]);
      expect(second.map((r) => [r.unit, r.amount])).toEqual([['FIXED', '2500.00']]);
      expect(await t.platform.rentalRate.count({ where: { productId: product.id } })).toBe(1);

      const audit = await t.platform.auditLog.findMany({
        where: { action: 'pricing.rates_replaced', entityId: product.id },
      });
      expect(audit).toHaveLength(2);
    });

    it('rejects rates that contradict each other', async () => {
      const { owner, product } = await business('Bad Rate Rentals');
      const put = (rates: object[]) => owner.put(`/products/${product.id}/rates`, { rates });

      const twice = await put([
        { unit: 'DAY', amount: '1' },
        { unit: 'DAY', amount: '2' },
      ]);
      expect(twice.status).toBe(422);
      expect(detailsOf(twice)['rates.1.unit']).toMatch(/twice/);

      const mixed = await put([
        { unit: 'FIXED', amount: '1' },
        { unit: 'DAY', amount: '2' },
      ]);
      expect(detailsOf(mixed)['rates.0.unit']).toMatch(/fixed price cannot be combined/i);

      expect((await put([{ unit: 'DAY', amount: '-5' }])).status).toBe(422);
      expect((await put([{ unit: 'DAY', amount: '1.999' }])).status).toBe(422);
      expect((await put([{ unit: 'YEAR', amount: '1' }])).status).toBe(422);
      expect(
        (await put([{ unit: 'FIXED', amount: '1', tiers: [{ fromUnits: 2, amount: '1' }] }]))
          .status,
      ).toBe(422);
      const stranger = await put([
        { unit: 'DAY', amount: '1', variantId: '01900000-0000-7000-8000-000000000001' },
      ]);
      expect(detailsOf(stranger)['rates.0.variantId']).toMatch(/does not belong/);
      // Nothing was saved by any of these.
      expect(await t.platform.rentalRate.count({ where: { productId: product.id } })).toBe(0);
      expect((await owner.get('/products/01900000-0000-7000-8000-000000000001/rates')).status).toBe(
        404,
      );
    });

    it('prices with the most specific group of rates', async () => {
      const { owner, product, main, north } = await business('Specific Rentals');
      const variant = (
        await owner.post(`/products/${product.id}/variants`, { name: 'Large' })
      ).body.data.variants.find((v: { name: string }) => v.name === 'Large') as { id: string };
      await setRates(owner, product.id, [
        { unit: 'HOUR', amount: '100' },
        { unit: 'HOUR', amount: '120', branchId: north.id },
        { unit: 'HOUR', amount: '150', variantId: variant.id },
        { unit: 'HOUR', amount: '180', variantId: variant.id, branchId: north.id },
      ]);
      const base = async (branchId: string, variantId: string | null) =>
        (await quote(owner, { productId: product.id, branchId, variantId, ...morning })).breakdown
          .baseAmount;
      expect(await base(main.id, null)).toBe('300.00');
      expect(await base(north.id, null)).toBe('360.00');
      expect(await base(main.id, variant.id)).toBe('450.00');
      expect(await base(north.id, variant.id)).toBe('540.00');
    });
  });

  // -------------------------------------------------------------------------
  describe('quotes', () => {
    it('returns the full breakdown, with tax from the business settings', async () => {
      const { owner, product, main } = await business('Quote Rentals', {
        rate: '12',
        inclusive: false,
      });
      await setRates(owner, product.id, [{ unit: 'HOUR', amount: '200' }]);
      const q = await quote(owner, { productId: product.id, branchId: main.id, ...morning });
      expect(q.product).toEqual({ id: product.id, name: product.name });
      expect(q.branch.id).toBe(main.id);
      expect(q.timezone).toBe('Asia/Manila');
      expect(q.start).toBe('2027-03-01T01:00:00.000Z');
      expect(q.issues).toEqual([]);
      expect(q.breakdown).toEqual({
        currency: 'PHP',
        baseRate: { unit: 'HOUR', amount: '200.00' },
        duration: {
          minutes: 180,
          parts: [{ unit: 'HOUR', count: 3, unitAmount: '200.00', amount: '600.00' }],
        },
        quantity: 1,
        baseAmount: '600.00',
        adjustments: [],
        subtotal: '600.00',
        discounts: [],
        discountTotal: '0.00',
        addOns: [],
        addOnTotal: '0.00',
        serviceFees: [],
        serviceFeeTotal: '0.00',
        tax: { rate: '12.00', inclusive: false, taxableAmount: '600.00', amount: '72.00' },
        chargesTotal: '672.00',
        deposit: '0.00',
        totalPayable: '672.00',
      });
      // The same request gives the same answer.
      const again = await quote(owner, { productId: product.id, branchId: main.id, ...morning });
      expect(again.breakdown).toEqual(q.breakdown);
    });

    it('reports tax inside the price when prices include it', async () => {
      const { owner, product, main } = await business('Inclusive Rentals', {
        rate: '12',
        inclusive: true,
      });
      await setRates(owner, product.id, [{ unit: 'FIXED', amount: '1120' }]);
      const { breakdown } = await quote(owner, {
        productId: product.id,
        branchId: main.id,
        quantity: 2,
        ...morning,
      });
      expect(breakdown.baseAmount).toBe('2240.00');
      expect(breakdown.tax.amount).toBe('240.00');
      expect(breakdown.chargesTotal).toBe('2240.00');
    });

    it('refuses to quote what it cannot price', async () => {
      const { owner, product, main } = await business('Empty Rentals');
      const body = { productId: product.id, branchId: main.id, ...morning };
      const noRate = await owner.post('/quotes', body);
      expect(noRate.status).toBe(422);
      expect(noRate.body.error.code).toBe('NO_RATE');

      await setRates(owner, product.id, [{ unit: 'HOUR', amount: '100' }]);
      const backwards = await owner.post('/quotes', {
        ...body,
        start: morning.end,
        end: morning.start,
      });
      expect(detailsOf(backwards).end).toMatch(/after the start/);
      expect((await owner.post('/quotes', { ...body, quantity: 0 })).status).toBe(422);
      expect(
        detailsOf(await owner.post('/quotes', { ...body, end: '2099-01-01T00:00:00Z' })).end,
      ).toMatch(/five years/);
      expect((await owner.post('/quotes', { ...body, start: '2027-03-01 09:00' })).status).toBe(
        422,
      );
      expect(
        detailsOf(
          await owner.post('/quotes', {
            ...body,
            productId: '01900000-0000-7000-8000-000000000001',
          }),
        ).productId,
      ).toMatch(/not found/);

      await owner.patch(`/products/${product.id}/status`, { status: 'ARCHIVED' }).expect(200);
      expect(detailsOf(await owner.post('/quotes', body)).productId).toMatch(/archived/);
    });
  });

  // -------------------------------------------------------------------------
  describe('pricing rules', () => {
    it('applies rules by scope: business, category, product, and branch', async () => {
      const { owner, main, north } = await business('Rule Rentals');
      const parent = await newCategory(owner, 'Vehicles');
      const child = await newCategory(owner, 'Vans', { parentId: parent.id });
      const van = await newProduct(owner, child.id);
      const other = await newProduct(owner, (await newCategory(owner, 'Tools')).id);
      for (const p of [van, other]) await setRates(owner, p.id, [{ unit: 'DAY', amount: '1000' }]);

      const rule = (body: object) =>
        created<PricingRuleInfo>(owner, '/pricing-rules', { type: 'WEEKEND', ...body });
      await rule({ name: 'Everything', adjustmentPercent: '10', priority: 1 });
      const forVehicles = await rule({
        name: 'Vehicles',
        adjustmentPercent: '20',
        categoryId: parent.id,
        priority: 2,
      });
      await rule({
        name: 'North vans',
        adjustmentPercent: '50',
        productId: van.id,
        branchId: north.id,
        priority: 3,
      });
      await rule({ name: 'Off', adjustmentPercent: '90', priority: 9, isActive: false });
      expect(forVehicles.conditions).toEqual({ daysOfWeek: [5, 6] });

      // Saturday 6 March 2027, one day.
      const saturday = { start: at('2027-03-06'), end: at('2027-03-07') };
      const adjusted = async (productId: string, branchId: string) =>
        (await quote(owner, { productId, branchId, ...saturday })).breakdown.adjustments.map(
          (a) => [a.label, a.amount],
        );
      expect(await adjusted(other.id, main.id)).toEqual([['Everything', '100.00']]);
      expect(await adjusted(van.id, main.id)).toEqual([['Vehicles', '200.00']]);
      expect(await adjusted(van.id, north.id)).toEqual([['North vans', '500.00']]);

      const listed: PricingRuleInfo[] = (
        await owner.get(`/pricing-rules?productId=${van.id}`).expect(200)
      ).body.data;
      expect(listed.map((r) => r.name)).toEqual(['Off', 'North vans', 'Vehicles', 'Everything']);
      const forOther: PricingRuleInfo[] = (
        await owner.get(`/pricing-rules?productId=${other.id}`).expect(200)
      ).body.data;
      expect(forOther.map((r) => r.name)).toEqual(['Off', 'Everything']);
    });

    it('uses the business holidays, per branch, and peak windows in local time', async () => {
      const { owner, product, main, north } = await business('Holiday Rentals');
      await setRates(owner, product.id, [{ unit: 'HOUR', amount: '100' }]);
      await owner.post('/business/holidays', { date: '2027-03-02', name: 'Everywhere' });
      await owner.post('/business/holidays', {
        date: '2027-03-03',
        name: 'North only',
        branchId: north.id,
      });
      await created(owner, '/pricing-rules', {
        name: 'Holiday',
        type: 'HOLIDAY',
        adjustmentPercent: '50',
      });
      await created(owner, '/pricing-rules', {
        name: 'Evening',
        type: 'PEAK',
        adjustmentPercent: '25',
        conditions: { startTime: '17:00', endTime: '21:00', daysOfWeek: [0] },
      });
      const lines = async (date: string, branchId: string, from = '09:00', to = '11:00') =>
        (
          await quote(owner, {
            productId: product.id,
            branchId,
            start: at(date, from),
            end: at(date, to),
          })
        ).breakdown.adjustments.map((a) => [a.label, a.minutes, a.amount]);
      expect(await lines('2027-03-02', main.id)).toEqual([['Holiday', 120, '100.00']]);
      expect(await lines('2027-03-03', main.id)).toEqual([]);
      expect(await lines('2027-03-03', north.id)).toEqual([['Holiday', 120, '100.00']]);
      // Monday 15:00–19:00: two of the four hours are in the evening window.
      expect(await lines('2027-03-01', main.id, '15:00', '19:00')).toEqual([
        ['Evening', 120, '50.00'],
      ]);
      // Tuesday is not in the rule's days; the holiday applies instead.
      expect(await lines('2027-03-02', main.id, '15:00', '19:00')).toEqual([
        ['Holiday', 240, '200.00'],
      ]);
    });

    it('applies long-term and customer-group discounts', async () => {
      const { owner, product, main } = await business('Discount Rule Rentals');
      await setRates(owner, product.id, [{ unit: 'DAY', amount: '1000' }]);
      await created(owner, '/pricing-rules', {
        name: 'Week or more',
        type: 'LONG_TERM',
        adjustmentPercent: '-10',
        conditions: { minDurationMinutes: 7 * 1440 },
      });
      await created(owner, '/pricing-rules', {
        name: 'Members',
        type: 'CUSTOMER',
        adjustmentPercent: '-5',
        conditions: { customerTag: 'Member' },
      });
      const body = {
        productId: product.id,
        branchId: main.id,
        start: at('2027-03-01'),
        end: at('2027-03-11'),
      };
      expect((await quote(owner, body)).breakdown.discounts).toEqual([
        expect.objectContaining({ label: 'Week or more', amount: '-1000.00' }),
      ]);
      const member = (await quote(owner, { ...body, customerTag: 'member' })).breakdown;
      expect(member.discounts.map((l) => l.amount)).toEqual(['-1000.00', '-500.00']);
      expect(member.totalPayable).toBe('8500.00');
      expect((await quote(owner, { ...body, end: at('2027-03-03') })).breakdown.discounts).toEqual(
        [],
      );
    });

    it('validates rules and supports edit and delete', async () => {
      const { owner, product, category } = await business('Rule Check Rentals');
      const post = (body: object) =>
        owner.post('/pricing-rules', { name: 'Rule', adjustmentPercent: '10', ...body });

      expect(detailsOf(await post({ type: 'PEAK' }))).toMatchObject({
        'conditions.startTime': expect.any(String),
        'conditions.endTime': expect.any(String),
      });
      expect(
        detailsOf(
          await post({ type: 'PEAK', conditions: { startTime: '18:00', endTime: '09:00' } }),
        )['conditions.endTime'],
      ).toMatch(/later than the start/);
      expect(
        detailsOf(
          await post({
            type: 'SEASONAL',
            conditions: { startDate: '2027-12-20', endDate: '2027-12-01' },
          }),
        )['conditions.endDate'],
      ).toMatch(/on or after/);
      expect(
        detailsOf(await post({ type: 'SEASONAL', conditions: { startDate: '2027-02-31' } })),
      ).toHaveProperty(['conditions.startDate']);
      expect(
        detailsOf(await post({ type: 'CUSTOMER', conditions: { customerTag: 'VIP' } }))
          .adjustmentPercent,
      ).toMatch(/negative/);
      expect(detailsOf(await post({ type: 'LONG_TERM', adjustmentPercent: '-5' }))).toHaveProperty([
        'conditions.minDurationMinutes',
      ]);
      expect((await post({ type: 'WEEKEND', adjustmentPercent: '0' })).status).toBe(422);
      expect((await post({ type: 'WEEKEND', adjustmentPercent: '-101' })).status).toBe(422);
      expect(
        detailsOf(await post({ type: 'WEEKEND', categoryId: category.id, productId: product.id }))
          .productId,
      ).toMatch(/not both/);
      expect(
        detailsOf(
          await post({ type: 'WEEKEND', productId: '01900000-0000-7000-8000-000000000001' }),
        ).productId,
      ).toMatch(/not found/);

      const rule = await created<PricingRuleInfo>(owner, '/pricing-rules', {
        name: 'Season',
        type: 'SEASONAL',
        adjustmentPercent: '15.5',
        conditions: { startDate: '2027-12-01', endDate: '2027-12-31', customerTag: 'ignored' },
      });
      expect(rule.conditions).toEqual({ startDate: '2027-12-01', endDate: '2027-12-31' });
      expect(rule.adjustmentPercent).toBe('15.50');

      const updated = await owner
        .put(`/pricing-rules/${rule.id}`, {
          name: 'Weekends',
          type: 'WEEKEND',
          adjustmentPercent: '20',
          conditions: { daysOfWeek: [4, 5, 6] },
          productId: product.id,
        })
        .expect(200);
      expect(updated.body.data).toMatchObject({
        name: 'Weekends',
        type: 'WEEKEND',
        product: { id: product.id },
        conditions: { daysOfWeek: [4, 5, 6] },
      });
      await owner.delete(`/pricing-rules/${rule.id}`).expect(204);
      expect((await owner.delete(`/pricing-rules/${rule.id}`)).status).toBe(404);
    });
  });

  // -------------------------------------------------------------------------
  describe('add-ons and fees', () => {
    it('always charges mandatory fees and adds the extras that were chosen', async () => {
      const { owner, product, main, category } = await business('Add-on Rentals');
      const other = await newProduct(owner, (await newCategory(owner, 'Else')).id);
      await setRates(owner, product.id, [{ unit: 'DAY', amount: '1000' }]);
      const addOn = (body: object) => created<AddOnInfo>(owner, '/add-ons', body);
      const fee = await addOn({
        name: 'Booking fee',
        pricingType: 'FLAT',
        amount: '50',
        isMandatory: true,
      });
      const helmet = await addOn({
        name: 'Helmet',
        pricingType: 'PER_DAY',
        amount: '100',
        categoryId: category.id,
      });
      const cover = await addOn({ name: 'Damage cover', pricingType: 'PERCENT', amount: '10' });
      const foreign = await addOn({
        name: 'Tripod',
        pricingType: 'FLAT',
        amount: '300',
        productId: other.id,
      });
      const retired = await addOn({
        name: 'Old extra',
        pricingType: 'FLAT',
        amount: '1',
        isActive: false,
      });

      const body = {
        productId: product.id,
        branchId: main.id,
        start: at('2027-03-01'),
        end: at('2027-03-03'),
      };
      const plain = (await quote(owner, body)).breakdown;
      expect(plain.addOns).toEqual([]);
      expect(plain.serviceFees.map((l) => [l.sourceId, l.amount])).toEqual([[fee.id, '50.00']]);
      expect(plain.totalPayable).toBe('2050.00');

      const full = (
        await quote(owner, {
          ...body,
          addOns: [{ addOnId: helmet.id, quantity: 2 }, { addOnId: cover.id }],
        })
      ).breakdown;
      expect(full.addOns.map((l) => [l.label, l.quantity, l.amount])).toEqual([
        ['Damage cover', 1, '200.00'],
        ['Helmet', 2, '400.00'],
      ]);
      expect(full.totalPayable).toBe('2650.00');

      for (const id of [foreign.id, retired.id]) {
        const refused = await owner.post('/quotes', { ...body, addOns: [{ addOnId: id }] });
        expect(refused.status).toBe(422);
        expect(detailsOf(refused)['addOns.0.addOnId']).toMatch(/not offered/);
      }
      expect(
        (
          await owner.post('/quotes', {
            ...body,
            addOns: [{ addOnId: helmet.id }, { addOnId: helmet.id }],
          })
        ).status,
      ).toBe(422);

      const offered: AddOnInfo[] = (await owner.get(`/add-ons?productId=${product.id}`).expect(200))
        .body.data;
      expect(offered.map((a) => a.name)).toEqual(['Booking fee', 'Damage cover', 'Helmet']);
      expect((await owner.get('/add-ons').expect(200)).body.data).toHaveLength(5);
    });

    it('validates add-ons and supports edit and delete', async () => {
      const { owner } = await business('Add-on Check Rentals');
      const first = await created<AddOnInfo>(owner, '/add-ons', {
        name: 'Delivery',
        pricingType: 'FLAT',
        amount: '250',
      });
      expect(
        (await owner.post('/add-ons', { name: 'delivery', pricingType: 'FLAT', amount: '1' }))
          .status,
      ).toBe(409);
      expect(
        detailsOf(
          await owner.post('/add-ons', { name: 'Cover', pricingType: 'PERCENT', amount: '150' }),
        ).amount,
      ).toMatch(/100 or less/);
      const updated = await owner
        .put(`/add-ons/${first.id}`, { name: 'Delivery', pricingType: 'PER_DAY', amount: '99.5' })
        .expect(200);
      expect(updated.body.data).toMatchObject({ pricingType: 'PER_DAY', amount: '99.50' });
      await owner.delete(`/add-ons/${first.id}`).expect(204);
      expect((await owner.delete(`/add-ons/${first.id}`)).status).toBe(404);
    });
  });

  // -------------------------------------------------------------------------
  describe('discount codes', () => {
    it('applies a valid code and explains why another is not applied', async () => {
      const { owner, product, main, tenantId } = await business('Code Rentals');
      await setRates(owner, product.id, [{ unit: 'HOUR', amount: '200' }]);
      const code = (body: object) =>
        created<DiscountCodeInfo>(owner, '/discount-codes', { type: 'PERCENT', ...body });
      const ten = await code({ code: 'save10', value: '10' });
      expect(ten.code).toBe('SAVE10');
      await code({ code: 'FLAT100', type: 'FIXED', value: '100' });
      await code({ code: 'BIGSPEND', value: '50', minSubtotal: '5000' });
      await code({ code: 'OLD', value: '10', validTo: '2020-01-01T00:00:00Z' });
      await code({ code: 'SOON', value: '10', validFrom: '2999-01-01T00:00:00Z' });
      await code({ code: 'OFF', value: '10', isActive: false });
      const spent = await code({ code: 'SPENT', value: '10', maxUses: 2 });
      await t.platform.discount.update({ where: { id: spent.id }, data: { usedCount: 2 } });

      const body = { productId: product.id, branchId: main.id, ...morning };
      const tryCode = async (discountCode: string) => {
        const q = await quote(owner, { ...body, discountCode });
        return [q.breakdown.discountTotal, q.discountCodeMessage];
      };
      expect(await tryCode('save10')).toEqual(['-60.00', null]);
      expect(await tryCode('FLAT100')).toEqual(['-100.00', null]);
      expect(await tryCode('BIGSPEND')).toEqual([
        '0.00',
        'This code needs a rental charge of at least 5000.00.',
      ]);
      expect(await tryCode('OLD')).toEqual(['0.00', 'This code has expired.']);
      expect(await tryCode('SOON')).toEqual(['0.00', 'This code is not active yet.']);
      expect(await tryCode('SPENT')).toEqual(['0.00', 'This code has been fully used.']);
      // Unknown and switched-off codes are indistinguishable.
      expect(await tryCode('OFF')).toEqual(['0.00', 'This code is not valid.']);
      expect(await tryCode('NOPE')).toEqual(['0.00', 'This code is not valid.']);

      // Quoting never uses a code up.
      const after = await t.platform.discount.findMany({ where: { tenantId } });
      expect(after.find((row) => row.code === 'SAVE10')!.usedCount).toBe(0);
    });

    it('validates codes and protects used ones', async () => {
      const { owner } = await business('Code Check Rentals');
      const post = (body: object) =>
        owner.post('/discount-codes', { code: 'CODE1', type: 'PERCENT', value: '10', ...body });
      const first: DiscountCodeInfo = (await post({})).body.data;
      expect((await post({})).status).toBe(409);
      expect((await post({ code: 'a b' })).status).toBe(422);
      expect(detailsOf(await post({ code: 'C2', value: '10' }))).toHaveProperty('code');
      expect(detailsOf(await post({ code: 'CODE2', value: '101' })).value).toMatch(/100 or less/);
      expect(detailsOf(await post({ code: 'CODE2', value: '0' })).value).toMatch(/above 0/);
      expect(
        detailsOf(
          await post({
            code: 'CODE2',
            validFrom: '2027-02-01T00:00:00Z',
            validTo: '2027-01-01T00:00:00Z',
          }),
        ).validTo,
      ).toMatch(/after the start/);

      await t.platform.discount.update({ where: { id: first.id }, data: { usedCount: 3 } });
      const shrink = await owner.put(`/discount-codes/${first.id}`, {
        code: 'CODE1',
        type: 'PERCENT',
        value: '10',
        maxUses: 2,
      });
      expect(detailsOf(shrink).maxUses).toMatch(/already been used 3 times/);
      expect((await owner.delete(`/discount-codes/${first.id}`)).status).toBe(409);
      const off = await owner
        .put(`/discount-codes/${first.id}`, {
          code: 'CODE1',
          type: 'FIXED',
          value: '25',
          isActive: false,
        })
        .expect(200);
      expect(off.body.data).toMatchObject({ type: 'FIXED', value: '25.00', isActive: false });

      // The database itself refuses nonsense, whatever the API allows.
      await expect(
        t.platform.discount.update({ where: { id: first.id }, data: { code: 'lower' } }),
      ).rejects.toThrow();
      await expect(
        t.platform.discount.update({ where: { id: first.id }, data: { maxUses: 1 } }),
      ).rejects.toThrow();
    });
  });

  // -------------------------------------------------------------------------
  describe('rental rules', () => {
    const blank = {
      minDurationMinutes: null,
      maxDurationMinutes: null,
      durationStepMinutes: null,
      minLeadMinutes: null,
      maxAdvanceDays: null,
      preparationMinutes: null,
      cleaningMinutes: null,
      returnBufferMinutes: null,
      withinBusinessHours: null,
      depositType: null,
      depositValue: null,
      lateFeeGraceMinutes: null,
      lateFeeUnit: null,
      lateFeeAmount: null,
      lateFeeCap: null,
      cancellationTiers: null,
      extensionAllowed: null,
    };

    it('inherits from the business to the category to the product', async () => {
      const { owner, product, category } = await business('Inherit Rentals');
      const effective = async () =>
        (await owner.get(`/rental-rules/effective?productId=${product.id}`).expect(200)).body
          .data as EffectiveRentalRules;
      expect(await effective()).toMatchObject({
        minDurationMinutes: 30,
        durationStepMinutes: 30,
        depositType: 'NONE',
        withinBusinessHours: false,
      });

      const save = async (body: object) => {
        const response = await owner.put('/rental-rules', body);
        expect(response.status, JSON.stringify(response.body)).toBe(200);
        return response.body.data as RentalRuleSetInfo;
      };
      await save({
        values: {
          minDurationMinutes: 60,
          cleaningMinutes: 15,
          maxAdvanceDays: 90,
          cancellationTiers: [
            { hoursBefore: 24, refundPercent: 50 },
            { hoursBefore: 72, refundPercent: 100 },
          ],
        },
      });
      await save({
        categoryId: category.id,
        values: { minDurationMinutes: 120, depositType: 'FIXED', depositValue: '500' },
      });
      const own = await save({
        productId: product.id,
        values: { cleaningMinutes: 0, lateFeeUnit: 'HOUR', lateFeeAmount: '100' },
      });
      expect(own.values).toEqual({
        ...blank,
        cleaningMinutes: 0,
        lateFeeUnit: 'HOUR',
        lateFeeAmount: '100.00',
      });
      expect(await effective()).toMatchObject({
        minDurationMinutes: 120,
        cleaningMinutes: 0,
        maxAdvanceDays: 90,
        depositType: 'FIXED',
        depositValue: '500.00',
        lateFeeAmount: '100.00',
        cancellationTiers: [
          { hoursBefore: 72, refundPercent: 100 },
          { hoursBefore: 24, refundPercent: 50 },
        ],
      });

      // Saving the same scope again replaces it rather than adding a second set.
      await save({ productId: product.id, values: { cleaningMinutes: 45 } });
      const sets: RentalRuleSetInfo[] = (await owner.get('/rental-rules').expect(200)).body.data;
      expect(
        sets.map((s) => (s.product ? 'product' : s.category ? 'category' : 'business')),
      ).toEqual(['business', 'category', 'product']);
      expect((await effective()).cleaningMinutes).toBe(45);
      expect((await effective()).lateFeeAmount).toBe('0.00');

      await owner.delete(`/rental-rules/${own.id}`).expect(204);
      expect((await effective()).cleaningMinutes).toBe(15);
    });

    it('checks a quote against the rules and takes the deposit from them', async () => {
      const { owner, product, main, north } = await business('Checked Rentals');
      await setRates(owner, product.id, [{ unit: 'HOUR', amount: '100' }]);
      const profile: BusinessProfile = (await owner.get('/business').expect(200)).body.data;
      const hours = { open: '09:00', close: '18:00' };
      await owner
        .put('/business', {
          ...profile,
          businessHours: {
            mon: hours,
            tue: hours,
            wed: hours,
            thu: hours,
            fri: hours,
            sat: hours,
            sun: null,
          },
        })
        .expect(200);
      await owner
        .put('/rental-rules', {
          values: {
            minDurationMinutes: 120,
            maxDurationMinutes: 480,
            durationStepMinutes: 60,
            preparationMinutes: 30,
            cleaningMinutes: 45,
            returnBufferMinutes: 15,
            withinBusinessHours: true,
            depositType: 'PERCENT',
            depositValue: '50',
          },
        })
        .expect(200);
      await created(owner, '/blackout-dates', {
        startDate: '2027-03-04',
        endDate: '2027-03-05',
        reason: 'Stocktake',
        branchId: north.id,
      });
      await owner.post('/business/holidays', { date: '2027-03-10', name: 'Founding day' });

      const check = async (date: string, from: string, to: string, branchId = main.id) =>
        quote(owner, {
          productId: product.id,
          branchId,
          start: at(date, from),
          end: at(date, to),
        });
      const fine = await check('2027-03-01', '10:00', '12:00');
      expect(fine.issues).toEqual([]);
      expect(fine.breakdown.deposit).toBe('100.00');
      expect(fine.breakdown.totalPayable).toBe('300.00');
      expect(fine.blockedFrom).toBe('2027-03-01T01:30:00.000Z');
      expect(fine.blockedUntil).toBe('2027-03-01T05:00:00.000Z');

      const codes = async (...args: Parameters<typeof check>) =>
        (await check(...args)).issues.map((issue) => issue.code);
      expect(await codes('2027-03-01', '10:00', '11:00')).toEqual(['TOO_SHORT']);
      expect(await codes('2027-03-01', '09:00', '18:00')).toEqual(['TOO_LONG']);
      expect(await codes('2027-03-01', '10:00', '12:30')).toEqual(['NOT_ON_STEP']);
      expect(await codes('2027-03-01', '07:00', '10:00')).toEqual(['OUTSIDE_BUSINESS_HOURS']);
      expect(await codes('2027-03-07', '10:00', '12:00')).toEqual(['OUTSIDE_BUSINESS_HOURS']);
      expect(await codes('2027-03-10', '10:00', '12:00')).toEqual(['ON_HOLIDAY']);
      expect(await codes('2027-03-04', '10:00', '12:00')).toEqual([]);
      expect(await codes('2027-03-04', '10:00', '12:00', north.id)).toEqual(['BLACKED_OUT']);
      // A problem with the period does not stop the price from being shown.
      expect((await check('2027-03-01', '10:00', '11:00')).breakdown.baseAmount).toBe('100.00');

      const past = await quote(owner, {
        productId: product.id,
        branchId: main.id,
        start: '2020-03-02T02:00:00Z',
        end: '2020-03-02T04:00:00Z',
      });
      expect(past.issues.map((issue) => issue.code)).toContain('TOO_SOON');
    });

    it('validates rule sets, in the API and in the database', async () => {
      const { owner, product, category, tenantId } = await business('Rule Set Check Rentals');
      const put = (values: object, scope: object = {}) =>
        owner.put('/rental-rules', { ...scope, values });
      expect(
        detailsOf(await put({ minDurationMinutes: 120, maxDurationMinutes: 60 }))[
          'values.maxDurationMinutes'
        ],
      ).toMatch(/at least the shortest/);
      expect(detailsOf(await put({ depositType: 'FIXED' }))['values.depositValue']).toMatch(
        /Enter the deposit/,
      );
      expect(detailsOf(await put({ depositValue: '5' }))['values.depositValue']).toMatch(
        /deposit type first/,
      );
      expect(
        detailsOf(await put({ depositType: 'PERCENT', depositValue: '150' }))[
          'values.depositValue'
        ],
      ).toMatch(/100 or less/);
      expect(detailsOf(await put({ lateFeeAmount: '5' }))['values.lateFeeAmount']).toMatch(
        /together/,
      );
      expect((await put({ minDurationMinutes: 0 })).status).toBe(422);
      expect((await put({ cleaningMinutes: -5 })).status).toBe(422);
      expect(
        (
          await put({
            cancellationTiers: [
              { hoursBefore: 24, refundPercent: 50 },
              { hoursBefore: 24, refundPercent: 80 },
            ],
          })
        ).status,
      ).toBe(422);
      expect(
        detailsOf(await put({}, { categoryId: category.id, productId: product.id })).productId,
      ).toMatch(/not both/);
      expect(await t.platform.rentalRuleSet.count({ where: { tenantId } })).toBe(0);

      await put({ minDurationMinutes: 60 }).expect(200);
      // One set per scope, even when written directly.
      await expect(
        t.platform.rentalRuleSet.create({ data: { tenantId, minDurationMinutes: 30 } }),
      ).rejects.toThrow();
      await expect(
        t.platform.rentalRuleSet.create({
          data: { tenantId, productId: product.id, minDurationMinutes: 60, maxDurationMinutes: 30 },
        }),
      ).rejects.toThrow();
      await expect(
        t.platform.rentalRuleSet.create({
          data: { tenantId, productId: product.id, cleaningMinutes: -1 },
        }),
      ).rejects.toThrow();
      await expect(
        t.platform.rentalRate.create({
          data: { tenantId, productId: product.id, unit: 'DAY', amount: '-1' },
        }),
      ).rejects.toThrow();
      await expect(
        t.platform.blackoutDate.create({
          data: {
            tenantId,
            startDate: new Date('2027-03-05T00:00:00Z'),
            endDate: new Date('2027-03-01T00:00:00Z'),
          },
        }),
      ).rejects.toThrow();
    });

    it('lists, creates, and removes blackout dates', async () => {
      const { owner, product } = await business('Blackout Rentals');
      const post = (body: object) => owner.post('/blackout-dates', body);
      expect(
        detailsOf(await post({ startDate: '2027-03-05', endDate: '2027-03-01' })).endDate,
      ).toMatch(/on or after/);
      expect((await post({ startDate: '05/03/2027', endDate: '2027-03-06' })).status).toBe(422);
      const later = (
        await post({ startDate: '2027-12-24', endDate: '2027-12-26', reason: 'Christmas' })
      ).body.data;
      const sooner = (
        await post({ startDate: '2027-04-01', endDate: '2027-04-01', productId: product.id })
      ).body.data;
      expect(sooner).toMatchObject({
        startDate: '2027-04-01',
        endDate: '2027-04-01',
        product: { id: product.id },
        branch: null,
      });
      const listed = (await owner.get('/blackout-dates').expect(200)).body.data as { id: string }[];
      expect(listed.map((b) => b.id)).toEqual([sooner.id, later.id]);
      await owner.delete(`/blackout-dates/${later.id}`).expect(204);
      expect((await owner.delete(`/blackout-dates/${later.id}`)).status).toBe(404);
    });
  });

  // -------------------------------------------------------------------------
  describe('access', () => {
    it('lets staff read and quote but not change pricing or see discount codes', async () => {
      const { owner, product, main } = await business('Access Rentals');
      await setRates(owner, product.id, [{ unit: 'HOUR', amount: '100' }]);
      const rule = await created<PricingRuleInfo>(owner, '/pricing-rules', {
        name: 'Weekend',
        type: 'WEEKEND',
        adjustmentPercent: '10',
      });
      const { browser: staff } = await inviteAndAccept(t, owner, 'STAFF');
      for (const path of [
        `/products/${product.id}/rates`,
        '/pricing-rules',
        '/add-ons',
        '/rental-rules',
        `/rental-rules/effective?productId=${product.id}`,
        '/blackout-dates',
      ]) {
        expect((await staff.get(path)).status, path).toBe(200);
      }
      await quote(staff, { productId: product.id, branchId: main.id, ...morning });
      expect((await staff.get('/discount-codes')).status).toBe(403);
      expect((await staff.put(`/products/${product.id}/rates`, { rates: [] })).status).toBe(403);
      expect(
        (await staff.post('/pricing-rules', { name: 'X', type: 'WEEKEND', adjustmentPercent: '1' }))
          .status,
      ).toBe(403);
      expect((await staff.delete(`/pricing-rules/${rule.id}`)).status).toBe(403);
      expect(
        (await staff.post('/add-ons', { name: 'X1', pricingType: 'FLAT', amount: '1' })).status,
      ).toBe(403);
      expect(
        (await staff.post('/discount-codes', { code: 'FREE', type: 'PERCENT', value: '100' }))
          .status,
      ).toBe(403);
      expect((await staff.put('/rental-rules', { values: {} })).status).toBe(403);
      expect(
        (await staff.post('/blackout-dates', { startDate: '2027-01-01', endDate: '2027-01-01' }))
          .status,
      ).toBe(403);

      const signedOut = new Browser(t);
      expect((await signedOut.get('/pricing-rules')).status).toBe(401);
      expect((await signedOut.post('/quotes', {})).status).toBe(401);
    });

    it('keeps a branch-restricted administrator inside their branches', async () => {
      const { owner, product, main, north } = await business('Reach Rentals');
      await setRates(owner, product.id, [{ unit: 'HOUR', amount: '100' }]);
      const everywhere = await created<PricingRuleInfo>(owner, '/pricing-rules', {
        name: 'Everywhere',
        type: 'WEEKEND',
        adjustmentPercent: '10',
      });
      const northOnly = await created<PricingRuleInfo>(owner, '/pricing-rules', {
        name: 'North',
        type: 'WEEKEND',
        adjustmentPercent: '10',
        branchId: north.id,
      });
      const { browser: admin, membershipId } = await inviteAndAccept(t, owner, 'TENANT_ADMIN');
      await owner.put(`/members/${membershipId}/branches`, { branchIds: [main.id] }).expect(200);

      const rule = (branchId: string | null) =>
        admin.post('/pricing-rules', {
          name: 'Mine',
          type: 'WEEKEND',
          adjustmentPercent: '5',
          branchId,
        });
      const mine = await rule(main.id);
      expect(mine.status).toBe(201);
      expect((await rule(north.id)).status).toBe(403);
      expect((await rule(null)).status).toBe(403);
      for (const other of [everywhere, northOnly]) {
        expect((await admin.delete(`/pricing-rules/${other.id}`)).status).toBe(403);
        expect(
          (
            await admin.put(`/pricing-rules/${other.id}`, {
              name: 'Taken',
              type: 'WEEKEND',
              adjustmentPercent: '5',
              branchId: main.id,
            })
          ).status,
        ).toBe(403);
      }
      // A rule cannot be moved out of reach either.
      expect(
        (
          await admin.put(`/pricing-rules/${mine.body.data.id}`, {
            name: 'Mine',
            type: 'WEEKEND',
            adjustmentPercent: '5',
            branchId: north.id,
          })
        ).status,
      ).toBe(403);
      await admin.delete(`/pricing-rules/${mine.body.data.id}`).expect(204);

      // What applies to every branch is out of reach.
      expect((await admin.put(`/products/${product.id}/rates`, { rates: [] })).status).toBe(403);
      expect(
        (await admin.post('/add-ons', { name: 'X1', pricingType: 'FLAT', amount: '1' })).status,
      ).toBe(403);
      expect(
        (await admin.post('/discount-codes', { code: 'FREE', type: 'PERCENT', value: '100' }))
          .status,
      ).toBe(403);
      expect((await admin.put('/rental-rules', { values: {} })).status).toBe(403);
      const blackout = { startDate: '2027-01-01', endDate: '2027-01-01' };
      expect((await admin.post('/blackout-dates', blackout)).status).toBe(403);
      expect(
        (await admin.post('/blackout-dates', { ...blackout, branchId: north.id })).status,
      ).toBe(403);
      expect((await admin.post('/blackout-dates', { ...blackout, branchId: main.id })).status).toBe(
        201,
      );

      // Quotes only for their own branch.
      await quote(admin, { productId: product.id, branchId: main.id, ...morning });
      const elsewhere = await admin.post('/quotes', {
        productId: product.id,
        branchId: north.id,
        ...morning,
      });
      expect(detailsOf(elsewhere).branchId).toMatch(/access/);
      expect(await t.platform.rentalRate.count({ where: { productId: product.id } })).toBe(1);
    });
  });

  // -------------------------------------------------------------------------
  describe('tenant isolation', () => {
    it('never reads, prices with, or changes another business’s pricing', async () => {
      const a = await business('Pricing Isolation A');
      const b = await business('Pricing Isolation B');
      const ids: Record<
        string,
        { rule: string; addOn: string; code: string; set: string; blackout: string }
      > = {};
      for (const side of [a, b]) {
        await setRates(side.owner, side.product.id, [{ unit: 'HOUR', amount: '100' }]);
        const rule = await created<PricingRuleInfo>(side.owner, '/pricing-rules', {
          name: 'Weekend',
          type: 'WEEKEND',
          adjustmentPercent: '10',
        });
        const addOn = await created<AddOnInfo>(side.owner, '/add-ons', {
          name: 'Extra',
          pricingType: 'FLAT',
          amount: '10',
        });
        const code = await created<DiscountCodeInfo>(side.owner, '/discount-codes', {
          code: 'SHARED',
          type: 'PERCENT',
          value: side === a ? '10' : '90',
        });
        const set = (await side.owner.put('/rental-rules', { values: { cleaningMinutes: 5 } })).body
          .data as RentalRuleSetInfo;
        const blackout = await created<{ id: string }>(side.owner, '/blackout-dates', {
          startDate: '2027-06-01',
          endDate: '2027-06-02',
        });
        ids[side.tenantId] = {
          rule: rule.id,
          addOn: addOn.id,
          code: code.id,
          set: set.id,
          blackout: blackout.id,
        };
      }
      const theirs = ids[b.tenantId]!;

      // Through the API, B's records do not exist for A.
      expect((await a.owner.get(`/products/${b.product.id}/rates`)).status).toBe(404);
      expect((await a.owner.put(`/products/${b.product.id}/rates`, { rates: [] })).status).toBe(
        404,
      );
      expect((await a.owner.get(`/rental-rules/effective?productId=${b.product.id}`)).status).toBe(
        404,
      );
      expect((await a.owner.delete(`/pricing-rules/${theirs.rule}`)).status).toBe(404);
      expect((await a.owner.delete(`/add-ons/${theirs.addOn}`)).status).toBe(404);
      expect((await a.owner.delete(`/discount-codes/${theirs.code}`)).status).toBe(404);
      expect((await a.owner.delete(`/rental-rules/${theirs.set}`)).status).toBe(404);
      expect((await a.owner.delete(`/blackout-dates/${theirs.blackout}`)).status).toBe(404);
      expect(
        (
          await a.owner.post('/pricing-rules', {
            name: 'Reach',
            type: 'WEEKEND',
            adjustmentPercent: '10',
            productId: b.product.id,
          })
        ).status,
      ).toBe(422);
      expect(
        (
          await a.owner.post('/quotes', {
            productId: b.product.id,
            branchId: a.main.id,
            ...morning,
          })
        ).status,
      ).toBe(422);
      expect(
        (
          await a.owner.post('/quotes', {
            productId: a.product.id,
            branchId: b.main.id,
            ...morning,
          })
        ).status,
      ).toBe(422);
      const withTheirAddOn = await a.owner.post('/quotes', {
        productId: a.product.id,
        branchId: a.main.id,
        ...morning,
        addOns: [{ addOnId: theirs.addOn }],
      });
      expect(withTheirAddOn.status).toBe(422);
      // The same code text resolves to each business's own code.
      const mine = await quote(a.owner, {
        productId: a.product.id,
        branchId: a.main.id,
        ...morning,
        discountCode: 'SHARED',
      });
      expect(mine.breakdown.discountTotal).toBe('-30.00');
      expect((await a.owner.get('/pricing-rules').expect(200)).body.data).toHaveLength(1);
      expect((await a.owner.get('/discount-codes').expect(200)).body.data).toHaveLength(1);
      expect(await t.platform.pricingRule.count({ where: { tenantId: b.tenantId } })).toBe(1);

      // As the application's own database role, inside A's context, with no WHERE clause.
      const seen = await t.appDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${a.tenantId}, true)`;
        const tenants = async (rows: Promise<{ tenantId: string }[]>) => [
          ...new Set((await rows).map((row) => row.tenantId)),
        ];
        return {
          rates: await tenants(tx.rentalRate.findMany({ select: { tenantId: true } })),
          rules: await tenants(tx.pricingRule.findMany({ select: { tenantId: true } })),
          addOns: await tenants(tx.addOn.findMany({ select: { tenantId: true } })),
          discounts: await tenants(tx.discount.findMany({ select: { tenantId: true } })),
          ruleSets: await tenants(tx.rentalRuleSet.findMany({ select: { tenantId: true } })),
          blackouts: await tenants(tx.blackoutDate.findMany({ select: { tenantId: true } })),
        };
      });
      for (const [table, tenants] of Object.entries(seen)) {
        expect(tenants, table).toEqual([a.tenantId]);
      }
      expect(await t.appDb.rentalRate.count()).toBe(0);
      expect(await t.appDb.discount.count()).toBe(0);
      await expect(
        t.appDb.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.tenant_id', ${a.tenantId}, true)`;
          return tx.discount.create({
            data: { tenantId: b.tenantId, code: 'PLANTED', type: 'PERCENT', value: '100' },
          });
        }),
      ).rejects.toThrow();
      // A rate cannot point at another tenant's product even with the right tenant ID on the row.
      await expect(
        t.appDb.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.tenant_id', ${a.tenantId}, true)`;
          return tx.rentalRate.create({
            data: { tenantId: a.tenantId, productId: b.product.id, unit: 'DAY', amount: '1' },
          });
        }),
      ).rejects.toThrow();
    });
  });
});
