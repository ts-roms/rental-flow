import type {
  BookingDetail,
  BranchInfo,
  BusinessProfile,
  CategoryDetail,
  CheckOutReadiness,
  ContractInfo,
  ContractTemplateInfo,
  CustomerDocumentInfo,
  CustomerInfo,
  DocumentInfo,
  DownloadLink,
  ProductDetail,
  RentalDetail,
  RentalSummary,
  ReturnPreview,
  UploadTicket,
} from '@rentflow/types';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Browser, bootTestApp, inviteAndAccept, type TestApp } from './harness.js';

let sequence = 0;
const unique = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(sequence += 1)}`;
const at = (date: string, time = '00:00') => `${date}T${time}:00+08:00`;
const HOUR = 3_600_000;

type Model = 'SERIALIZED' | 'QUANTITY' | 'RESOURCE';

/** The smallest valid PNG: one transparent pixel. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

describe('Rentals, agreements, and documents', () => {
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

  const detailsOf = (response: {
    body: { error?: { details?: { path: string; message: string }[] } };
  }) => Object.fromEntries((response.body.error?.details ?? []).map((d) => [d.path, d.message]));

  async function ok<T>(response: Promise<{ status: number; body: { data: T } }>, status = 200) {
    const settled = await response;
    expect(settled.status, JSON.stringify(settled.body)).toBe(status);
    return settled.body.data;
  }
  const created = <T>(browser: Browser, path: string, body: object) =>
    ok<T>(browser.post(path, body), 201);

  async function business(name: string) {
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
      .put('/business', { ...profile, taxRate: '0', taxInclusive: false, handoverPayment: 'NONE' })
      .expect(200);
    const customer = await created<CustomerInfo>(owner, '/customers', {
      firstName: 'Carla',
      lastName: unique('Customer'),
      phone: '09171234567',
    });
    return { owner, tenantId, main, north, customer };
  }

  async function product(owner: Browser, model: Model, hourly = '100', daily = '1000') {
    const category = await created<CategoryDetail>(owner, '/categories', {
      name: unique('Category'),
      inventoryModel: model,
    });
    const made = await created<ProductDetail>(owner, '/products', {
      categoryId: category.id,
      name: unique(model === 'RESOURCE' ? 'Court' : model === 'QUANTITY' ? 'Chair' : 'Car'),
      inventoryModel: model,
    });
    await owner.patch(`/products/${made.id}/status`, { status: 'ACTIVE' }).expect(200);
    await owner
      .put(`/products/${made.id}/rates`, {
        rates: [
          { unit: 'HOUR', amount: hourly },
          { unit: 'DAY', amount: daily },
        ],
      })
      .expect(200);
    return made;
  }

  const asset = (owner: Browser, productId: string, branchId: string) =>
    created<{ id: string; assetTag: string }>(owner, '/assets', {
      productId,
      branchId,
      assetTag: unique('TAG').toUpperCase(),
    });

  /** A confirmed booking. */
  async function confirmed(browser: Browser, body: object): Promise<BookingDetail> {
    const booking = await created<BookingDetail>(browser, '/bookings', body);
    return ok<BookingDetail>(browser.post(`/bookings/${booking.id}/confirm`, {}));
  }

  const readiness = (browser: Browser, bookingId: string) =>
    ok<CheckOutReadiness>(browser.get(`/bookings/${bookingId}/check-out`));

  /** Issues the agreement and records the customer's acknowledgment. */
  async function agreed(browser: Browser, bookingId: string): Promise<ContractInfo> {
    const contract = await created<ContractInfo>(browser, `/bookings/${bookingId}/contracts`, {});
    return ok<ContractInfo>(
      browser.post(`/contracts/${contract.id}/acknowledge`, { signerName: 'Carla Customer' }),
    );
  }

  /** Uploads a picture through the signed link, as a browser would. */
  async function upload(browser: Browser, body: object, bytes = PNG): Promise<DocumentInfo> {
    const ticket = await created<UploadTicket>(browser, '/documents/uploads', {
      fileName: 'photo.png',
      mimeType: 'image/png',
      sizeBytes: bytes.byteLength,
      ...body,
    });
    const put = await fetch(ticket.upload.url, {
      method: 'PUT',
      headers: ticket.upload.headers,
      body: new Uint8Array(bytes),
    });
    expect(put.status, await put.text()).toBe(200);
    return ok<DocumentInfo>(browser.post(`/documents/${ticket.document.id}/complete`, {}));
  }

  /** Makes a rental that is out look as if it went out a day ago and is in its `hours`-th late hour. */
  async function makeLate(rentalId: string, hours: number) {
    const now = Date.now();
    await t.platform.rental.update({
      where: { id: rentalId },
      data: {
        checkedOutAt: new Date(now - 24 * HOUR),
        dueAt: new Date(now - (hours - 0.5) * HOUR),
      },
    });
  }

  const period = { startsAt: at('2027-03-01', '09:00'), endsAt: at('2027-03-03', '09:00') };

  // -------------------------------------------------------------------------
  describe('rental agreements', () => {
    it('issues a PDF from the wording in force, reachable only through a short-lived link', async () => {
      const { owner, tenantId, main, customer } = await business('Agreement Rentals');
      const car = await product(owner, 'SERIALIZED');
      const unit = await asset(owner, car.id, main.id);
      const booking = await confirmed(owner, {
        customerId: customer.id,
        branchId: main.id,
        ...period,
        items: [{ productId: car.id }],
      });

      const contract = await created<ContractInfo>(owner, `/bookings/${booking.id}/contracts`, {});
      expect(contract).toMatchObject({
        number: `${booking.reference}-A1`,
        status: 'ISSUED',
        templateVersion: 1,
        signatureProvider: 'none',
        acknowledgment: null,
        document: { kind: 'CONTRACT', status: 'READY', mimeType: 'application/pdf' },
      });
      // Nothing in the answer says where the file is kept.
      expect(JSON.stringify(contract)).not.toMatch(/storageKey|X-Amz|localhost:9000/);

      const link = await ok<DownloadLink>(owner.get(`/documents/${contract.document.id}/download`));
      expect(link.fileName).toBe(`${booking.reference}-A1.pdf`);
      const life = new Date(link.expiresAt).getTime() - Date.now();
      expect(life).toBeGreaterThan(0);
      expect(life).toBeLessThanOrEqual(900_000);
      expect(new URL(link.url).searchParams.get('X-Amz-Expires')).toBe('120');

      const file = await fetch(link.url);
      expect(file.status).toBe(200);
      expect(file.headers.get('content-disposition')).toContain('attachment');
      const pdf = Buffer.from(await file.arrayBuffer());
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(pdf.byteLength).toBe(contract.document.sizeBytes);

      // Without the signature the store gives nothing, and a changed one is refused.
      const bare = new URL(link.url);
      bare.search = '';
      expect((await fetch(bare)).status).toBe(403);
      const forged = new URL(link.url);
      forged.searchParams.set('X-Amz-Signature', 'a'.repeat(64));
      expect((await fetch(forged)).status).toBe(403);

      // Every link handed out is on record.
      const history = await ok<{ user: { id: string } | null }[]>(
        owner.get(`/documents/${contract.document.id}/downloads`),
      );
      expect(history).toHaveLength(1);
      expect(history[0]!.user!.id).toBe(owner.context!.user.id);

      // Agreements are kept.
      expect((await owner.delete(`/documents/${contract.document.id}`)).status).toBe(409);

      const stored = await t.platform.document.findUniqueOrThrow({
        where: { id: contract.document.id },
      });
      expect(stored.storageKey.startsWith(`${tenantId}/contract/`)).toBe(true);
      expect(stored.checksum).toMatch(/^[0-9a-f]{64}$/);
      expect(unit.assetTag).toBeTruthy();
    });

    it('records an acknowledgment once, and replaces an acknowledged agreement only on request', async () => {
      const { owner, main, customer } = await business('Acknowledge Rentals');
      const car = await product(owner, 'SERIALIZED');
      await asset(owner, car.id, main.id);
      const booking = await confirmed(owner, {
        customerId: customer.id,
        branchId: main.id,
        ...period,
        items: [{ productId: car.id }],
      });
      const { browser: staff } = await inviteAndAccept(t, owner, 'STAFF');

      const first = await created<ContractInfo>(staff, `/bookings/${booking.id}/contracts`, {});
      // Issuing again before anyone agreed simply replaces it.
      const second = await created<ContractInfo>(staff, `/bookings/${booking.id}/contracts`, {});
      expect(second.number).toBe(`${booking.reference}-A2`);
      const stale = await staff.post(`/contracts/${first.id}/acknowledge`, { signerName: 'Carla' });
      expect(stale.status).toBe(409);

      expect(
        detailsOf(await staff.post(`/contracts/${second.id}/acknowledge`, { signerName: 'C' })),
      ).toHaveProperty('signerName');
      const done = await ok<ContractInfo>(
        staff.post(`/contracts/${second.id}/acknowledge`, {
          signerName: 'Carla Customer',
          method: 'IN_PERSON',
          note: 'Read aloud at the counter',
        }),
      );
      expect(done).toMatchObject({
        status: 'ACKNOWLEDGED',
        acknowledgment: {
          signerName: 'Carla Customer',
          method: 'IN_PERSON',
          recordedBy: { id: staff.context!.user.id },
        },
      });
      expect(done.acknowledgedAt).not.toBeNull();
      expect(
        (await staff.post(`/contracts/${second.id}/acknowledge`, { signerName: 'Carla' })).status,
      ).toBe(409);

      // What was agreed is tied to the exact file.
      const row = await t.platform.rentalContract.findUniqueOrThrow({
        where: { id: second.id },
        include: { document: true },
      });
      expect((row.acknowledgment as { documentChecksum: string }).documentChecksum).toBe(
        row.document.checksum,
      );

      // Replacing an acknowledged agreement is deliberate and a manager's call.
      expect((await staff.post(`/bookings/${booking.id}/contracts`, {})).status).toBe(409);
      expect(
        (await staff.post(`/bookings/${booking.id}/contracts`, { replaceAcknowledged: true }))
          .status,
      ).toBe(403);
      const third = await created<ContractInfo>(owner, `/bookings/${booking.id}/contracts`, {
        replaceAcknowledged: true,
      });
      expect(third).toMatchObject({ number: `${booking.reference}-A3`, status: 'ISSUED' });
      const all = await ok<ContractInfo[]>(owner.get(`/bookings/${booking.id}/contracts`));
      expect(all.map((contract) => contract.status)).toEqual(['ISSUED', 'VOID', 'VOID']);
    });

    it('versions the wording and refuses placeholders it cannot fill', async () => {
      const { owner, main, customer } = await business('Wording Rentals');
      const { browser: staff } = await inviteAndAccept(t, owner, 'STAFF');

      const initial = await ok<ContractTemplateInfo[]>(owner.get('/contract-templates'));
      expect(initial).toHaveLength(1);
      expect(initial[0]).toMatchObject({ version: 1, isActive: true, isDefault: true });
      const fields = await ok<{ key: string }[]>(owner.get('/contract-templates/fields'));
      expect(fields.map((field) => field.key)).toContain('customer.name');

      const body = `# Our terms\n\n{{customer.name}} rents {{items}} from {{business.name}} until {{rental.end}}. Total {{total}}.`;
      expect(
        detailsOf(
          await owner.put('/contract-templates', { name: 'Ours', body: `${body} {{iban}}` }),
        ).body,
      ).toMatch(/\{\{iban\}\}/);
      expect((await staff.put('/contract-templates', { name: 'Ours', body })).status).toBe(403);

      const saved = await ok<ContractTemplateInfo>(
        owner.put('/contract-templates', { name: 'Ours', body }),
      );
      expect(saved).toMatchObject({ version: 2, isActive: true, isDefault: false });
      const after = await ok<ContractTemplateInfo[]>(owner.get('/contract-templates'));
      expect(after.map((each) => [each.version, each.isActive])).toEqual([
        [2, true],
        [1, false],
      ]);

      const car = await product(owner, 'SERIALIZED');
      await asset(owner, car.id, main.id);
      const booking = await confirmed(owner, {
        customerId: customer.id,
        branchId: main.id,
        ...period,
        items: [{ productId: car.id }],
      });
      const contract = await created<ContractInfo>(owner, `/bookings/${booking.id}/contracts`, {});
      expect(contract.templateVersion).toBe(2);

      // Not before the booking is confirmed.
      const pending = await created<BookingDetail>(owner, '/bookings', {
        customerId: customer.id,
        branchId: main.id,
        startsAt: at('2027-04-01', '09:00'),
        endsAt: at('2027-04-02', '09:00'),
        items: [{ productId: car.id }],
      });
      expect((await owner.post(`/bookings/${pending.id}/contracts`, {})).status).toBe(409);
    });
  });

  // -------------------------------------------------------------------------
  describe('an individually tracked item, from confirmed to completed', () => {
    it('hands over, extends, takes back late with damage, and leaves the asset in the right state', async () => {
      const { owner, tenantId, main, customer } = await business('Car Lifecycle Rentals');
      const car = await product(owner, 'SERIALIZED');
      await ok(
        owner.put('/rental-rules', {
          productId: car.id,
          values: { lateFeeUnit: 'HOUR', lateFeeAmount: '100' },
        }),
      );
      const unit = await asset(owner, car.id, main.id);
      const booking = await confirmed(owner, {
        customerId: customer.id,
        branchId: main.id,
        ...period,
        items: [{ productId: car.id }],
      });
      expect(booking.totalAmount).toBe('2000.00');

      // Before an agreement exists the desk is told what is missing.
      const before = await readiness(owner, booking.id);
      expect(before).toMatchObject({ problems: [], needsContract: true, contract: null });
      expect(before.units).toHaveLength(1);
      expect(before.units[0]).toMatchObject({ kind: 'ASSET', label: unit.assetTag, quantity: 1 });
      expect(before.warnings.join(' ')).toMatch(/early/);
      expect(before.warnings.join(' ')).toMatch(/identity document/);
      const refused = await owner.post('/rentals', { bookingId: booking.id });
      expect(refused.status).toBe(409);
      expect(refused.body.error.code).toBe('NOT_READY');
      expect(refused.body.error.details[0].message).toMatch(/No rental agreement/);

      await agreed(owner, booking.id);
      const photo = await upload(owner, { kind: 'INSPECTION_PHOTO', bookingId: booking.id });
      const allocationId = before.units[0]!.allocationId;
      const rental = await created<RentalDetail>(owner, '/rentals', {
        bookingId: booking.id,
        notes: 'Keys and papers handed over',
        units: [
          {
            allocationId,
            readings: { odometer: 42_000, fuelPercent: 100, accessories: ['Spare tyre', 'Jack'] },
            condition: 'GOOD',
            checklist: [
              { label: 'Lights', result: 'OK' },
              { label: 'Bodywork', result: 'ISSUE', notes: 'Scratch on rear bumper' },
            ],
            photoIds: [photo.id],
          },
        ],
      });
      expect(rental).toMatchObject({
        status: 'ACTIVE',
        overdue: false,
        withoutContract: false,
        dueAt: booking.endsAt,
        booking: { status: 'CHECKED_OUT' },
        actions: ['check_in', 'extend', 'add_charge', 'waive_charge'],
        contract: { status: 'ACKNOWLEDGED' },
      });
      expect(rental.items[0]).toMatchObject({
        kind: 'ASSET',
        outReadings: { odometer: 42_000, fuelPercent: 100 },
        outCondition: 'GOOD',
        inReadings: null,
      });
      expect(rental.inspections).toHaveLength(1);
      expect(rental.inspections[0]).toMatchObject({ type: 'CHECK_OUT', condition: 'GOOD' });
      expect(rental.inspections[0]!.items).toHaveLength(2);
      expect(rental.inspections[0]!.photos.map((each) => each.id)).toEqual([photo.id]);

      // A photograph on record cannot be removed or attached twice.
      expect((await owner.delete(`/documents/${photo.id}`)).status).toBe(409);

      // The booking moved on, and the unit is held from now.
      const out = await ok<BookingDetail>(owner.get(`/bookings/${booking.id}`));
      expect(out.status).toBe('CHECKED_OUT');
      expect(out.history[0]).toMatchObject({ fromStatus: 'CONFIRMED', toStatus: 'CHECKED_OUT' });
      const held = await t.platform.bookingAllocation.findFirstOrThrow({
        where: { tenantId, assetId: unit.id, active: true },
      });
      expect(held.startsAt.getTime()).toBeLessThanOrEqual(Date.now());
      // It cannot go out twice.
      expect((await owner.post('/rentals', { bookingId: booking.id })).status).toBe(409);

      // Extending by a day costs a day, and leaves the booked price alone.
      const extended = await ok<RentalDetail>(
        owner.post(`/rentals/${rental.id}/extend`, {
          newDueAt: at('2027-03-04', '09:00'),
          reason: 'Customer asked for one more day',
        }),
      );
      expect(new Date(extended.dueAt).toISOString()).toBe(
        new Date(at('2027-03-04', '09:00')).toISOString(),
      );
      expect(extended.extensions).toHaveLength(1);
      expect(extended.extensions[0]).toMatchObject({ priceDelta: '1000.00' });
      expect(extended.charges).toHaveLength(1);
      expect(extended.charges[0]).toMatchObject({
        type: 'EXTENSION',
        amount: '1000.00',
        status: 'PENDING',
      });
      expect(extended.chargesOutstanding).toBe('1000.00');
      expect(extended.bookingTotal).toBe('2000.00');
      expect(
        detailsOf(
          await owner.post(`/rentals/${rental.id}/extend`, { newDueAt: at('2027-03-02', '09:00') }),
        ),
      ).toHaveProperty('newDueAt');

      // Three hours late.
      await makeLate(rental.id, 3);
      const listed = await ok<RentalSummary[]>(owner.get('/rentals?overdue=true'));
      expect(listed.map((each) => each.id)).toEqual([rental.id]);
      // While it is out past its time, the unit is not promised to anyone new.
      const whileOverdue = await owner.post('/bookings', {
        customerId: customer.id,
        branchId: main.id,
        startsAt: at('2027-06-01', '09:00'),
        endsAt: at('2027-06-02', '09:00'),
        items: [{ productId: car.id }],
      });
      expect(whileOverdue.status).toBe(409);
      expect(whileOverdue.body.error.code).toBe('NOT_AVAILABLE');
      const preview = await ok<ReturnPreview>(owner.get(`/rentals/${rental.id}/return-preview`));
      expect(preview.lateFee).toBe('300.00');
      expect(preview.lateMinutes).toBeGreaterThanOrEqual(150);

      const item = rental.items[0]!;
      // Everything must be listed, and counts are not for tracked items.
      expect(
        detailsOf(
          await owner.post(`/rentals/${rental.id}/check-in`, {
            items: [{ rentalItemId: item.id, quantityMissing: 1 }],
          }),
        ),
      ).toHaveProperty('items.0.quantityDamaged');

      const returned = await ok<RentalDetail>(
        owner.post(`/rentals/${rental.id}/check-in`, {
          notes: 'Returned with a dent',
          items: [
            {
              rentalItemId: item.id,
              readings: { odometer: 42_350, fuelPercent: 50 },
              condition: 'FAIR',
              assetStatus: 'MAINTENANCE',
              checklist: [{ label: 'Bodywork', result: 'ISSUE', notes: 'New dent, left door' }],
              damages: [
                {
                  severity: 'MODERATE',
                  description: 'Dent on the left door',
                  estimatedCost: '3500',
                  chargeAmount: '2500.00',
                },
              ],
            },
          ],
        }),
      );
      expect(returned).toMatchObject({
        status: 'RETURNED',
        overdue: false,
        booking: { status: 'COMPLETED' },
        actions: ['add_charge', 'waive_charge'],
      });
      expect(returned.returnedAt).not.toBeNull();
      expect(returned.items[0]).toMatchObject({
        inReadings: { odometer: 42_350, fuelPercent: 50 },
        inCondition: 'FAIR',
      });
      const charges = Object.fromEntries(
        returned.charges.map((charge) => [charge.type, charge.amount]),
      );
      expect(charges).toEqual({ EXTENSION: '1000.00', DAMAGE: '2500.00', LATE_FEE: '300.00' });
      expect(returned.chargesOutstanding).toBe('3800.00');
      const checkIn = returned.inspections.find((each) => each.type === 'CHECK_IN')!;
      expect(checkIn.damages).toHaveLength(1);
      expect(checkIn.damages[0]).toMatchObject({
        severity: 'MODERATE',
        estimatedCost: '3500.00',
        charge: { amount: '2500.00', status: 'PENDING' },
      });

      // The asset: condition recorded, held for maintenance, and no longer allocated.
      const after = await t.platform.asset.findUniqueOrThrow({ where: { id: unit.id } });
      expect(after).toMatchObject({ condition: 'FAIR', operationalStatus: 'MAINTENANCE' });
      const log = await t.platform.assetConditionLog.findMany({ where: { assetId: unit.id } });
      expect(log.map((entry) => entry.condition)).toContain('FAIR');
      const moves = await t.platform.inventoryMovement.findMany({
        where: { tenantId, assetId: unit.id, type: 'ASSET_STATUS_CHANGED' },
      });
      expect(moves.at(-1)!.details).toMatchObject({ from: 'AVAILABLE', to: 'MAINTENANCE' });
      expect(
        await t.platform.bookingAllocation.count({
          where: { tenantId, assetId: unit.id, active: true },
        }),
      ).toBe(0);
      const closed = await ok<BookingDetail>(owner.get(`/bookings/${booking.id}`));
      expect(closed.status).toBe('COMPLETED');
      expect(closed.history[0]).toMatchObject({ fromStatus: 'CHECKED_OUT', toStatus: 'COMPLETED' });

      // Done is done.
      expect(
        (await owner.post(`/rentals/${rental.id}/check-in`, { items: [{ rentalItemId: item.id }] }))
          .status,
      ).toBe(409);
      expect(
        (await owner.post(`/rentals/${rental.id}/extend`, { newDueAt: at('2027-03-09') })).status,
      ).toBe(409);

      // A late fee can be let go afterwards, with a reason, and stays on record.
      const late = returned.charges.find((charge) => charge.type === 'LATE_FEE')!;
      expect(
        detailsOf(await owner.post(`/rentals/${rental.id}/charges/${late.id}/waive`, {})),
      ).toHaveProperty('reason');
      const waived = await ok<RentalDetail>(
        owner.post(`/rentals/${rental.id}/charges/${late.id}/waive`, {
          reason: 'Traffic accident',
        }),
      );
      expect(waived.charges.find((charge) => charge.id === late.id)).toMatchObject({
        status: 'WAIVED',
        waivedReason: 'Traffic accident',
      });
      expect(waived.chargesOutstanding).toBe('3500.00');
      expect(
        (
          await owner.post(`/rentals/${rental.id}/charges/${late.id}/waive`, {
            reason: 'Once more',
          })
        ).status,
      ).toBe(409);

      // A unit held for maintenance cannot be booked again until it is released.
      const next = await owner.post('/bookings', {
        customerId: customer.id,
        branchId: main.id,
        startsAt: at('2027-05-01', '09:00'),
        endsAt: at('2027-05-02', '09:00'),
        items: [{ productId: car.id }],
      });
      expect(next.status).toBe(409);

      const audit = await t.platform.auditLog.findMany({
        where: { tenantId, action: { startsWith: 'rental.' } },
        select: { action: true },
      });
      expect(audit.map((entry) => entry.action).sort()).toEqual([
        'rental.charge_waived',
        'rental.checked_in',
        'rental.checked_out',
        'rental.extended',
      ]);
    });

    it('refuses an extension into someone else’s booking', async () => {
      const { owner, main, customer } = await business('Extension Clash Rentals');
      const car = await product(owner, 'SERIALIZED');
      await asset(owner, car.id, main.id);
      const base = { customerId: customer.id, branchId: main.id, items: [{ productId: car.id }] };
      const first = await confirmed(owner, { ...base, ...period });
      await confirmed(owner, {
        ...base,
        startsAt: at('2027-03-04', '09:00'),
        endsAt: at('2027-03-05', '09:00'),
      });
      await agreed(owner, first.id);
      const rental = await created<RentalDetail>(owner, '/rentals', { bookingId: first.id });

      const clash = await owner.post(`/rentals/${rental.id}/extend`, {
        newDueAt: at('2027-03-04', '12:00'),
      });
      expect(clash.status).toBe(409);
      expect(clash.body.error.code).toBe('NOT_AVAILABLE');
      const unchanged = await ok<RentalDetail>(owner.get(`/rentals/${rental.id}`));
      expect(unchanged.dueAt).toBe(first.endsAt);
      expect(unchanged.extensions).toEqual([]);

      // Up to the next booking is fine.
      const fits = await ok<RentalDetail>(
        owner.post(`/rentals/${rental.id}/extend`, { newDueAt: at('2027-03-04', '09:00') }),
      );
      expect(fits.extensions).toHaveLength(1);
    });

    it('will not hand over early into someone else’s booking, or to a blocked customer', async () => {
      const { owner, main, customer } = await business('Early Clash Rentals');
      const car = await product(owner, 'SERIALIZED');
      await asset(owner, car.id, main.id);
      const base = { branchId: main.id, items: [{ productId: car.id }] };
      await confirmed(owner, { ...base, customerId: customer.id, ...period });
      const later = await confirmed(owner, {
        ...base,
        customerId: customer.id,
        startsAt: at('2027-03-10', '09:00'),
        endsAt: at('2027-03-11', '09:00'),
      });
      await agreed(owner, later.id);
      // The unit is promised to the earlier booking in between.
      const early = await owner.post('/rentals', { bookingId: later.id });
      expect(early.status).toBe(409);
      expect(early.body.error.code).toBe('NOT_AVAILABLE');
      const still = await ok<BookingDetail>(owner.get(`/bookings/${later.id}`));
      expect(still.status).toBe('CONFIRMED');

      const full: CustomerInfo = (await owner.get(`/customers/${customer.id}`).expect(200)).body
        .data;
      await owner.put(`/customers/${customer.id}`, { ...full, status: 'BLOCKED' }).expect(200);
      const blocked = await readiness(owner, later.id);
      expect(blocked.problems.join(' ')).toMatch(/blocked/);
    });

    it('lets a manager hand over without an agreement, and nobody else', async () => {
      const { owner, tenantId, main, customer } = await business('Override Rentals');
      const car = await product(owner, 'SERIALIZED');
      await asset(owner, car.id, main.id);
      const booking = await confirmed(owner, {
        customerId: customer.id,
        branchId: main.id,
        ...period,
        items: [{ productId: car.id }],
      });
      const { browser: staff } = await inviteAndAccept(t, owner, 'STAFF');
      const { browser: cashier } = await inviteAndAccept(t, owner, 'CASHIER');

      expect((await cashier.post('/rentals', { bookingId: booking.id })).status).toBe(403);
      expect(
        (await staff.post('/rentals', { bookingId: booking.id, withoutContract: true })).status,
      ).toBe(403);
      const rental = await created<RentalDetail>(owner, '/rentals', {
        bookingId: booking.id,
        withoutContract: true,
      });
      expect(rental.withoutContract).toBe(true);
      const audit = await t.platform.auditLog.findFirstOrThrow({
        where: { tenantId, action: 'rental.checked_out' },
      });
      expect(audit.metadata).toMatchObject({ withoutContract: true });

      // Staff take it back, but cannot waive, extend, backdate, or add charges.
      const item = rental.items[0]!;
      expect(staff.context!.permissions).toContain('rentals.process');
      expect(
        (await staff.post(`/rentals/${rental.id}/extend`, { newDueAt: at('2027-03-05') })).status,
      ).toBe(403);
      expect(
        (
          await staff.post(`/rentals/${rental.id}/charges`, {
            type: 'SERVICE',
            description: 'Delivery',
            amount: '100',
          })
        ).status,
      ).toBe(403);
      await makeLate(rental.id, 2);
      const items = [{ rentalItemId: item.id }];
      expect(
        (
          await staff.post(`/rentals/${rental.id}/check-in`, {
            items,
            waiveLateFee: true,
            waiveReason: 'Because',
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await staff.post(`/rentals/${rental.id}/check-in`, {
            items,
            returnedAt: new Date(Date.now() - 3 * HOUR).toISOString(),
          })
        ).status,
      ).toBe(403);
      expect(
        detailsOf(
          await owner.post(`/rentals/${rental.id}/check-in`, {
            items,
            returnedAt: new Date(Date.now() + HOUR).toISOString(),
          }),
        ),
      ).toHaveProperty('returnedAt');

      // A manager records the true, earlier return time: back before it was due.
      const back = await ok<RentalDetail>(
        owner.post(`/rentals/${rental.id}/check-in`, {
          items,
          returnedAt: new Date(Date.now() - 3 * HOUR).toISOString(),
        }),
      );
      expect(back.status).toBe('RETURNED');
      expect(back.charges).toEqual([]);
      const freed = await t.platform.asset.findFirstOrThrow({ where: { tenantId } });
      expect(freed.operationalStatus).toBe('AVAILABLE');
    });

    it('charges nothing when a manager waives the late fee at return, and keeps the record', async () => {
      const { owner, main, customer } = await business('Waive Rentals');
      const car = await product(owner, 'SERIALIZED');
      await ok(
        owner.put('/rental-rules', {
          productId: car.id,
          values: { lateFeeUnit: 'HOUR', lateFeeAmount: '100' },
        }),
      );
      await asset(owner, car.id, main.id);
      const booking = await confirmed(owner, {
        customerId: customer.id,
        branchId: main.id,
        ...period,
        items: [{ productId: car.id }],
      });
      await agreed(owner, booking.id);
      const rental = await created<RentalDetail>(owner, '/rentals', { bookingId: booking.id });
      await makeLate(rental.id, 5);
      const items = [{ rentalItemId: rental.items[0]!.id }];
      expect(
        detailsOf(
          await owner.post(`/rentals/${rental.id}/check-in`, { items, waiveLateFee: true }),
        ),
      ).toHaveProperty('waiveReason');
      const back = await ok<RentalDetail>(
        owner.post(`/rentals/${rental.id}/check-in`, {
          items,
          waiveLateFee: true,
          waiveReason: 'Our branch opened late',
        }),
      );
      expect(back.charges).toHaveLength(1);
      expect(back.charges[0]).toMatchObject({
        type: 'LATE_FEE',
        amount: '500.00',
        status: 'WAIVED',
        waivedReason: 'Our branch opened late',
      });
      expect(back.chargesOutstanding).toBe('0.00');
    });

    it('lets only one of several simultaneous hand-overs through', async () => {
      const { owner, tenantId, main, customer } = await business('Race Desk Rentals');
      const car = await product(owner, 'SERIALIZED');
      await asset(owner, car.id, main.id);
      const booking = await confirmed(owner, {
        customerId: customer.id,
        branchId: main.id,
        ...period,
        items: [{ productId: car.id }],
      });
      await agreed(owner, booking.id);
      const responses = await Promise.all(
        Array.from({ length: 6 }, () => owner.post('/rentals', { bookingId: booking.id })),
      );
      const statuses = responses.map((response) => response.status).sort((x, y) => x - y);
      expect(statuses).toEqual([201, 409, 409, 409, 409, 409]);
      expect(await t.platform.rental.count({ where: { tenantId } })).toBe(1);
      expect(await t.platform.rentalItem.count({ where: { tenantId } })).toBe(1);
    });
  });

  // -------------------------------------------------------------------------
  describe('counted stock and bookable resources', () => {
    it('takes damaged and missing units out of stock at return', async () => {
      const { owner, tenantId, main, customer } = await business('Chair Return Rentals');
      const chair = await product(owner, 'QUANTITY', '5', '10');
      await owner
        .post('/inventory/receive', { productId: chair.id, branchId: main.id, quantity: 10 })
        .then((response) => expect(response.status).toBe(200));
      const booking = await confirmed(owner, {
        customerId: customer.id,
        branchId: main.id,
        ...period,
        items: [{ productId: chair.id, quantity: 6 }],
      });
      await agreed(owner, booking.id);
      const ready = await readiness(owner, booking.id);
      expect(ready.units).toHaveLength(1);
      expect(ready.units[0]).toMatchObject({ kind: 'QUANTITY', quantity: 6 });
      // A condition is for tracked items only.
      expect(
        detailsOf(
          await owner.post('/rentals', {
            bookingId: booking.id,
            units: [{ allocationId: ready.units[0]!.allocationId, condition: 'GOOD' }],
          }),
        ),
      ).toHaveProperty('units.0.condition');
      const rental = await created<RentalDetail>(owner, '/rentals', { bookingId: booking.id });
      const item = rental.items[0]!;
      expect(item).toMatchObject({ kind: 'QUANTITY', quantity: 6 });

      expect(
        detailsOf(
          await owner.post(`/rentals/${rental.id}/check-in`, {
            items: [{ rentalItemId: item.id, quantityDamaged: 4, quantityMissing: 3 }],
          }),
        ),
      ).toHaveProperty('items.0.quantityMissing');
      const back = await ok<RentalDetail>(
        owner.post(`/rentals/${rental.id}/check-in`, {
          items: [
            {
              rentalItemId: item.id,
              quantityDamaged: 2,
              quantityMissing: 1,
              missingCharge: '450',
              damages: [
                { severity: 'MINOR', description: 'Two cracked seats', chargeAmount: '300' },
              ],
            },
          ],
        }),
      );
      expect(back.items[0]).toMatchObject({ quantityDamaged: 2, quantityMissing: 1 });
      expect(
        Object.fromEntries(back.charges.map((charge) => [charge.type, charge.amount])),
      ).toEqual({ DAMAGE: '300.00', MISSING_ITEM: '450.00' });

      const balance = await t.platform.inventoryBalance.findFirstOrThrow({
        where: { tenantId, productId: chair.id, branchId: main.id },
      });
      expect(balance).toMatchObject({ quantityTotal: 9, quantityUnavailable: 2 });
      const moves = await t.platform.inventoryMovement.findMany({
        where: { tenantId, productId: chair.id, type: { in: ['WRITE_OFF', 'MARK_UNAVAILABLE'] } },
      });
      expect(moves.map((move) => move.type).sort()).toEqual(['MARK_UNAVAILABLE', 'WRITE_OFF']);
      // Seven usable chairs remain for the same dates.
      const again = await owner.post('/bookings', {
        customerId: customer.id,
        branchId: main.id,
        ...period,
        items: [{ productId: chair.id, quantity: 8 }],
      });
      expect(again.status).toBe(409);
      await created(owner, '/bookings', {
        customerId: customer.id,
        branchId: main.id,
        ...period,
        items: [{ productId: chair.id, quantity: 7 }],
      });
    });

    it('refuses to extend counted stock that others have booked', async () => {
      const { owner, main, customer } = await business('Chair Extension Rentals');
      const chair = await product(owner, 'QUANTITY', '5', '10');
      await owner
        .post('/inventory/receive', { productId: chair.id, branchId: main.id, quantity: 10 })
        .then((response) => expect(response.status).toBe(200));
      const base = { customerId: customer.id, branchId: main.id };
      const first = await confirmed(owner, {
        ...base,
        ...period,
        items: [{ productId: chair.id, quantity: 6 }],
      });
      await confirmed(owner, {
        ...base,
        startsAt: at('2027-03-03', '12:00'),
        endsAt: at('2027-03-04', '12:00'),
        items: [{ productId: chair.id, quantity: 6 }],
      });
      await agreed(owner, first.id);
      const rental = await created<RentalDetail>(owner, '/rentals', { bookingId: first.id });
      const clash = await owner.post(`/rentals/${rental.id}/extend`, {
        newDueAt: at('2027-03-03', '18:00'),
      });
      expect(clash.status).toBe(409);
      expect(clash.body.error.code).toBe('NOT_AVAILABLE');
      await ok(owner.post(`/rentals/${rental.id}/extend`, { newDueAt: at('2027-03-03', '12:00') }));
    });

    it('takes a court booking through hand-over and return', async () => {
      const { owner, tenantId, main, customer } = await business('Court Lifecycle Rentals');
      const courts = await product(owner, 'RESOURCE');
      const court = await created<{ id: string }>(owner, '/resources', {
        productId: courts.id,
        branchId: main.id,
        code: unique('CT').toUpperCase(),
        name: 'Court 1',
      });
      const booking = await confirmed(owner, {
        customerId: customer.id,
        branchId: main.id,
        startsAt: at('2027-03-01', '09:00'),
        endsAt: at('2027-03-01', '11:00'),
        items: [{ productId: courts.id }],
      });
      await agreed(owner, booking.id);
      const rental = await created<RentalDetail>(owner, '/rentals', { bookingId: booking.id });
      expect(rental.items[0]).toMatchObject({ kind: 'RESOURCE', label: 'Court 1' });
      const back = await ok<RentalDetail>(
        owner.post(`/rentals/${rental.id}/check-in`, {
          items: [{ rentalItemId: rental.items[0]!.id }],
        }),
      );
      expect(back).toMatchObject({ status: 'RETURNED', booking: { status: 'COMPLETED' } });
      expect(
        await t.platform.bookingAllocation.count({
          where: { tenantId, resourceId: court.id, active: true },
        }),
      ).toBe(0);
    });
  });

  // -------------------------------------------------------------------------
  describe('files', () => {
    it('accepts uploads through a signed link and checks what arrived', async () => {
      const { owner, tenantId, main, customer } = await business('Upload Rentals');
      const car = await product(owner, 'SERIALIZED');
      await asset(owner, car.id, main.id);
      const booking = await confirmed(owner, {
        customerId: customer.id,
        branchId: main.id,
        ...period,
        items: [{ productId: car.id }],
      });
      const base = { kind: 'BOOKING_ATTACHMENT', bookingId: booking.id, fileName: 'note.png' };

      // What may be uploaded.
      const bad = await owner.post('/documents/uploads', {
        ...base,
        mimeType: 'text/html',
        sizeBytes: 10,
      });
      expect(detailsOf(bad)).toHaveProperty('mimeType');
      expect(
        detailsOf(
          await owner.post('/documents/uploads', {
            ...base,
            mimeType: 'image/png',
            sizeBytes: 11 * 1024 * 1024,
          }),
        ),
      ).toHaveProperty('sizeBytes');
      expect(
        detailsOf(
          await owner.post('/documents/uploads', {
            ...base,
            fileName: '../../etc/passwd',
            mimeType: 'image/png',
            sizeBytes: 10,
          }),
        ),
      ).toHaveProperty('fileName');
      expect(
        detailsOf(
          await owner.post('/documents/uploads', {
            kind: 'INSPECTION_PHOTO',
            bookingId: booking.id,
            fileName: 'scan.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 10,
          }),
        ),
      ).toHaveProperty('mimeType');

      // Not finished until the file is there.
      const ticket = await created<UploadTicket>(owner, '/documents/uploads', {
        ...base,
        mimeType: 'image/png',
        sizeBytes: PNG.byteLength,
      });
      expect(ticket.document.status).toBe('PENDING');
      expect(ticket.upload.method).toBe('PUT');
      const early = await owner.post(`/documents/${ticket.document.id}/complete`, {});
      expect(early.status).toBe(409);
      expect(early.body.error.code).toBe('UPLOAD_INCOMPLETE');
      expect((await owner.get(`/documents/${ticket.document.id}/download`)).status).toBe(404);

      // The link takes only the type and size that were announced.
      const wrongType = await fetch(ticket.upload.url, {
        method: 'PUT',
        headers: { 'Content-Type': 'text/html' },
        body: new Uint8Array(PNG),
      });
      expect(wrongType.status).toBe(403);
      const wrongSize = await fetch(ticket.upload.url, {
        method: 'PUT',
        headers: ticket.upload.headers,
        body: new Uint8Array(Buffer.concat([PNG, PNG])),
      });
      expect(wrongSize.status).toBe(403);

      // A web page announced as a picture: the link accepts it, because the
      // type and size match what was announced, but it is refused and removed
      // when the upload is confirmed.
      const page = Buffer.from('<html><script>alert(1)</script></html>');
      const disguised = await created<UploadTicket>(owner, '/documents/uploads', {
        ...base,
        mimeType: 'image/png',
        sizeBytes: page.byteLength,
      });
      const sent = await fetch(disguised.upload.url, {
        method: 'PUT',
        headers: disguised.upload.headers,
        body: new Uint8Array(page),
      });
      expect(sent.status).toBe(200);
      const refused = await owner.post(`/documents/${disguised.document.id}/complete`, {});
      expect(refused.status).toBe(422);
      expect(await t.platform.document.count({ where: { id: disguised.document.id } })).toBe(0);

      const put = await fetch(ticket.upload.url, {
        method: 'PUT',
        headers: ticket.upload.headers,
        body: new Uint8Array(PNG),
      });
      expect(put.status).toBe(200);
      const ready = await ok<DocumentInfo>(
        owner.post(`/documents/${ticket.document.id}/complete`, {}),
      );
      expect(ready).toMatchObject({ status: 'READY', sizeBytes: PNG.byteLength });

      const listed = await ok<DocumentInfo[]>(owner.get(`/documents?bookingId=${booking.id}`));
      expect(listed.map((each) => each.id)).toEqual([ready.id]);
      const link = await ok<DownloadLink>(owner.get(`/documents/${ready.id}/download`));
      const fetched = Buffer.from(await (await fetch(link.url)).arrayBuffer());
      expect(fetched.equals(PNG)).toBe(true);

      // Usage counts the file.
      const usage = (await owner.get('/billing').expect(200)).body.data.usage;
      expect(usage.storageBytes).toBe(PNG.byteLength);

      // Removing it removes the object too.
      await owner.delete(`/documents/${ready.id}`).expect(204);
      expect((await fetch(link.url)).status).toBe(404);
      expect(await t.platform.document.count({ where: { tenantId } })).toBe(0);
    });

    it('holds a business to the storage its plan includes', async () => {
      const { owner, tenantId, main, customer } = await business('Small Storage Rentals');
      const car = await product(owner, 'SERIALIZED');
      await asset(owner, car.id, main.id);
      const booking = await confirmed(owner, {
        customerId: customer.id,
        branchId: main.id,
        ...period,
        items: [{ productId: car.id }],
      });
      const subscription = await t.platform.subscription.findUniqueOrThrow({
        where: { tenantId },
        include: { plan: true },
      });
      const { id: _id, createdAt: _c, updatedAt: _u, ...plan } = subscription.plan;
      const limited = await t.platform.subscriptionPlan.create({
        data: {
          ...plan,
          features: plan.features as string[],
          key: `LIMITED_${Date.now().toString(36).toUpperCase()}S`,
          name: 'Limited storage',
          isPublic: false,
          maxStorageMb: 1,
        },
      });
      try {
        await t.platform.subscription.update({
          where: { tenantId },
          data: { planId: limited.id, extraStorageMb: 0 },
        });
        const refused = await owner.post('/documents/uploads', {
          kind: 'BOOKING_ATTACHMENT',
          bookingId: booking.id,
          fileName: 'big.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 2 * 1024 * 1024,
        });
        expect(refused.status).toBe(409);
        expect(refused.body.error.code).toBe('PLAN_LIMIT_REACHED');
        await created(owner, '/documents/uploads', {
          kind: 'BOOKING_ATTACHMENT',
          bookingId: booking.id,
          fileName: 'small.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 500 * 1024,
        });
      } finally {
        await t.platform.subscription.update({
          where: { tenantId },
          data: { planId: subscription.planId },
        });
        await t.platform.subscriptionPlan.delete({ where: { id: limited.id } });
      }
    });

    it('keeps customer documents, their verification, and expiry', async () => {
      const { owner, main, customer } = await business('Identity Rentals');
      const { browser: staff } = await inviteAndAccept(t, owner, 'STAFF');
      const { browser: inventory } = await inviteAndAccept(t, owner, 'INVENTORY_MANAGER');

      const file = await upload(staff, { kind: 'CUSTOMER_DOCUMENT', customerId: customer.id });
      expect(
        detailsOf(
          await staff.post(`/customers/${customer.id}/documents`, {
            documentId: file.id,
            type: 'DRIVERS_LICENSE',
            referenceHint: 'N01-23-456789',
          }),
        ),
      ).toHaveProperty('referenceHint');
      const documents = await created<CustomerDocumentInfo[]>(
        staff,
        `/customers/${customer.id}/documents`,
        {
          documentId: file.id,
          type: 'DRIVERS_LICENSE',
          label: 'Licence, front',
          referenceHint: '6789',
          expiresOn: '2020-01-31',
        },
      );
      expect(documents).toHaveLength(1);
      expect(documents[0]).toMatchObject({
        type: 'DRIVERS_LICENSE',
        referenceHint: '6789',
        expired: true,
        verifiedAt: null,
      });
      // One file, one record.
      expect(
        detailsOf(
          await staff.post(`/customers/${customer.id}/documents`, {
            documentId: file.id,
            type: 'OTHER',
          }),
        ),
      ).toHaveProperty('documentId');

      const verified = await ok<CustomerDocumentInfo[]>(
        staff.post(`/customers/${customer.id}/documents/${documents[0]!.id}/verify`, {}),
      );
      expect(verified[0]!.verifiedBy!.id).toBe(staff.context!.user.id);

      // Someone without customer access cannot open it, even knowing its id.
      expect((await inventory.get(`/customers/${customer.id}/documents`)).status).toBe(403);
      expect((await inventory.get(`/documents/${file.id}/download`)).status).toBe(404);
      await ok(staff.get(`/documents/${file.id}/download`));

      // The desk is warned about the expired licence.
      const car = await product(owner, 'SERIALIZED');
      await asset(owner, car.id, main.id);
      const booking = await confirmed(owner, {
        customerId: customer.id,
        branchId: main.id,
        ...period,
        items: [{ productId: car.id }],
      });
      const ready = await readiness(owner, booking.id);
      expect(ready.customer.documents).toHaveLength(1);
      expect(ready.warnings.join(' ')).toMatch(/expired on 2020-01-31/);
      expect(ready.warnings.join(' ')).toMatch(/No verified, unexpired/);

      await staff.delete(`/customers/${customer.id}/documents/${documents[0]!.id}`).expect(204);
      expect(
        await ok<CustomerDocumentInfo[]>(staff.get(`/customers/${customer.id}/documents`)),
      ).toEqual([]);
      expect((await staff.get(`/documents/${file.id}/download`)).status).toBe(404);
    });
  });

  // -------------------------------------------------------------------------
  describe('who can see what', () => {
    it('keeps staff to their branches', async () => {
      const { owner, main, north, customer } = await business('Branch Desk Rentals');
      const car = await product(owner, 'SERIALIZED');
      await asset(owner, car.id, main.id);
      const booking = await confirmed(owner, {
        customerId: customer.id,
        branchId: main.id,
        ...period,
        items: [{ productId: car.id }],
      });
      const contract = await agreed(owner, booking.id);
      const rental = await created<RentalDetail>(owner, '/rentals', { bookingId: booking.id });

      const { browser: staff, membershipId } = await inviteAndAccept(t, owner, 'STAFF');
      await owner.put(`/members/${membershipId}/branches`, { branchIds: [north.id] }).expect(200);

      expect(await ok<RentalSummary[]>(staff.get('/rentals'))).toEqual([]);
      expect((await staff.get(`/rentals/${rental.id}`)).status).toBe(404);
      expect((await staff.get(`/bookings/${booking.id}/check-out`)).status).toBe(404);
      expect((await staff.get(`/bookings/${booking.id}/contracts`)).status).toBe(404);
      expect((await staff.get(`/documents/${contract.document.id}/download`)).status).toBe(404);
      expect((await staff.get(`/documents?bookingId=${booking.id}`)).status).toBe(404);
      expect(
        (
          await staff.post(`/rentals/${rental.id}/check-in`, {
            items: [{ rentalItemId: rental.items[0]!.id }],
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await staff.post('/documents/uploads', {
            kind: 'INSPECTION_PHOTO',
            bookingId: booking.id,
            fileName: 'x.png',
            mimeType: 'image/png',
            sizeBytes: 10,
          })
        ).status,
      ).toBe(422);
    });

    it('isolates rentals, agreements, and files between businesses', async () => {
      const a = await business('Rental Tenant A');
      const b = await business('Rental Tenant B');
      const car = await product(a.owner, 'SERIALIZED');
      await asset(a.owner, car.id, a.main.id);
      const booking = await confirmed(a.owner, {
        customerId: a.customer.id,
        branchId: a.main.id,
        ...period,
        items: [{ productId: car.id }],
      });
      const contract = await agreed(a.owner, booking.id);
      const photo = await upload(a.owner, { kind: 'INSPECTION_PHOTO', bookingId: booking.id });
      const ready = await readiness(a.owner, booking.id);
      const rental = await created<RentalDetail>(a.owner, '/rentals', {
        bookingId: booking.id,
        units: [{ allocationId: ready.units[0]!.allocationId, photoIds: [photo.id] }],
      });

      expect(await ok<RentalSummary[]>(b.owner.get('/rentals'))).toEqual([]);
      for (const path of [
        `/rentals/${rental.id}`,
        `/rentals/${rental.id}/return-preview`,
        `/bookings/${booking.id}/check-out`,
        `/bookings/${booking.id}/contracts`,
        `/documents/${contract.document.id}/download`,
        `/documents/${contract.document.id}/downloads`,
        `/documents/${photo.id}/download`,
        `/documents?bookingId=${booking.id}`,
      ]) {
        expect((await b.owner.get(path)).status, path).toBe(404);
      }
      expect((await b.owner.post('/rentals', { bookingId: booking.id })).status).toBe(404);
      expect(
        (await b.owner.post(`/contracts/${contract.id}/acknowledge`, { signerName: 'Mallory' }))
          .status,
      ).toBe(404);
      expect((await b.owner.post(`/bookings/${booking.id}/contracts`, {})).status).toBe(404);
      expect(
        (
          await b.owner.post(`/rentals/${rental.id}/check-in`, {
            items: [{ rentalItemId: rental.items[0]!.id }],
          })
        ).status,
      ).toBe(404);
      expect((await b.owner.delete(`/documents/${photo.id}`)).status).toBe(404);

      // Another business's photograph cannot be attached to this one's inspection.
      const carB = await product(b.owner, 'SERIALIZED');
      await asset(b.owner, carB.id, b.main.id);
      const bookingB = await confirmed(b.owner, {
        customerId: b.customer.id,
        branchId: b.main.id,
        ...period,
        items: [{ productId: carB.id }],
      });
      const readyB = await readiness(b.owner, bookingB.id);
      expect(
        detailsOf(
          await b.owner.post('/rentals', {
            bookingId: bookingB.id,
            withoutContract: true,
            units: [{ allocationId: readyB.units[0]!.allocationId, photoIds: [photo.id] }],
          }),
        ),
      ).toHaveProperty('units.0.photoIds');

      // Row-level security holds on its own.
      const seen = await t.appDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${b.tenantId}, true)`;
        const where = { where: { tenantId: a.tenantId } };
        return [
          await tx.document.count(where),
          await tx.documentDownload.count(where),
          await tx.documentTemplate.count(where),
          await tx.rental.count(where),
          await tx.rentalItem.count(where),
          await tx.rentalContract.count(where),
          await tx.inspection.count(where),
          await tx.inspectionPhoto.count(where),
        ];
      });
      expect(seen).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
      const own = await t.platform.inspectionPhoto.count({ where: { tenantId: a.tenantId } });
      expect(own).toBe(1);
    });
  });
});
