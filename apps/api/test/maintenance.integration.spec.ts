import { raiseDueWorkOrders } from '@rentflow/database';
import type {
  BookingDetail,
  BranchInfo,
  BusinessProfile,
  CategoryDetail,
  CheckOutReadiness,
  CustomerInfo,
  DownloadLink,
  MaintenanceOverview,
  MaintenancePhotoTicket,
  MaintenanceRequestInfo,
  MaintenanceScheduleInfo,
  ProductDetail,
  UnitMaintenanceHistory,
  WorkOrderDetail,
  WorkOrderSummary,
} from '@rentflow/types';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Browser, bootTestApp, inviteAndAccept, type TestApp } from './harness.js';

let sequence = 0;
const unique = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(sequence += 1)}`;
const at = (date: string, time = '09:00') => `${date}T${time}:00+08:00`;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

interface Reply<T> {
  status: number;
  body: { data: T; error?: { code: string; message: string; details?: { path: string }[] } };
}

describe('Maintenance', () => {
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

  async function ok<T>(response: Promise<Reply<T>> | PromiseLike<Reply<T>>, status = 200) {
    const settled = await response;
    expect(settled.status, JSON.stringify(settled.body)).toBe(status);
    return settled.body.data;
  }
  const created = <T>(browser: Browser, path: string, body: object) =>
    ok<T>(browser.post(path, body), 201);
  const codeOf = (response: Reply<unknown>) => response.body.error?.code;
  const paths = (response: Reply<unknown>) =>
    (response.body.error?.details ?? []).map((detail) => detail.path);

  /** A business with a car product, two cars, and a customer. */
  async function business(name: string) {
    const owner = new Browser(t);
    await owner.register(name);
    const tenantId = owner.context!.tenant!.id;
    const branches: BranchInfo[] = (await owner.get('/branches').expect(200)).body.data;
    const main = branches.find((branch) => branch.isDefault)!;
    const profile: BusinessProfile = (await owner.get('/business').expect(200)).body.data;
    await owner
      .put('/business', { ...profile, taxRate: '0', taxInclusive: false, handoverPayment: 'NONE' })
      .expect(200);
    const customer = await created<CustomerInfo>(owner, '/customers', {
      firstName: 'Carla',
      lastName: unique('Customer'),
      phone: '09171234567',
    });
    const category = await created<CategoryDetail>(owner, '/categories', {
      name: unique('Cars'),
      inventoryModel: 'SERIALIZED',
    });
    const car = await created<ProductDetail>(owner, '/products', {
      categoryId: category.id,
      name: unique('Car'),
      inventoryModel: 'SERIALIZED',
    });
    await owner.patch(`/products/${car.id}/status`, { status: 'ACTIVE' }).expect(200);
    await owner
      .put(`/products/${car.id}/rates`, { rates: [{ unit: 'DAY', amount: '1000' }] })
      .expect(200);
    const assets: { id: string; assetTag: string }[] = [];
    for (let i = 0; i < 2; i += 1) {
      assets.push(
        await created(owner, '/assets', {
          productId: car.id,
          branchId: main.id,
          assetTag: unique('CAR').toUpperCase(),
        }),
      );
    }
    const wants = (from: string, to: string) => ({
      customerId: customer.id,
      branchId: main.id,
      startsAt: at(from),
      endsAt: at(to),
      items: [{ productId: car.id }],
    });
    const book = (from: string, to: string) =>
      owner.post('/bookings', wants(from, to)) as Promise<Reply<BookingDetail>>;
    const statusOf = async (assetId: string) =>
      (await t.platform.asset.findUniqueOrThrow({ where: { id: assetId } })).operationalStatus;
    return { owner, tenantId, main, customer, car, assets, book, statusOf };
  }

  const plan = (assetId: string, from: string, to: string, extra: object = {}) => ({
    assetId,
    title: 'Replace brake pads',
    plannedStart: at(from),
    plannedEnd: at(to),
    ...extra,
  });

  // -------------------------------------------------------------------------
  describe('from a reported problem to finished work', () => {
    it('follows a request through a work order, and keeps the unit out of booking meanwhile', async () => {
      const { owner, assets, book, statusOf } = await business('Repair Rentals');
      const [first, second] = assets as [(typeof assets)[0], (typeof assets)[0]];

      const reported = await created<MaintenanceRequestInfo>(owner, '/maintenance/requests', {
        assetId: first.id,
        title: 'Brakes squeal',
        description: 'Noticed on return.',
        priority: 'HIGH',
      });
      expect(reported).toMatchObject({
        number: 'MR-000001',
        status: 'OPEN',
        source: 'MANUAL',
        unit: { kind: 'ASSET', id: first.id, label: first.assetTag, status: 'AVAILABLE' },
      });

      const order = await created<WorkOrderDetail>(owner, '/maintenance/work-orders', {
        requestId: reported.id,
        title: 'Replace brake pads',
        plannedStart: at('2027-04-05'),
        plannedEnd: at('2027-04-07'),
      });
      expect(order).toMatchObject({
        number: 'WO-000001',
        status: 'SCHEDULED',
        outOfService: true,
        notReserved: false,
        unit: { id: first.id },
        request: { id: reported.id },
        downtimeMinutes: null,
      });
      expect(
        (await ok<MaintenanceRequestInfo>(owner.get(`/maintenance/requests/${reported.id}`)))
          .status,
      ).toBe('IN_PROGRESS');
      // A request with open work cannot be closed by hand.
      const early = await owner.post(`/maintenance/requests/${reported.id}/close`, {
        outcome: 'RESOLVED',
        resolution: 'Done',
      });
      expect([early.status, codeOf(early)]).toEqual([409, 'MAINTENANCE_WRONG_STATUS']);

      // While the work is planned, only the other car can be booked for that time.
      const one = await ok(book('2027-04-05', '2027-04-06'), 201);
      expect(one.items[0]!.allocations[0]!.assetId).toBe(second.id);
      const none = await book('2027-04-05', '2027-04-06');
      expect([none.status, codeOf(none)]).toEqual([409, 'NOT_AVAILABLE']);
      // Outside the planned time the car is still bookable: the work has not started.
      const later = await ok(book('2027-04-20', '2027-04-21'), 201);
      await ok(owner.post(`/bookings/${later.id}/cancel`, { reason: 'test' }), 200);

      // Completing needs the work to have started.
      const tooSoon = await owner.post(`/maintenance/work-orders/${order.id}/complete`, {
        outcome: 'RETURNED_TO_SERVICE',
        workDone: 'Nothing yet',
      });
      expect([tooSoon.status, codeOf(tooSoon)]).toEqual([409, 'MAINTENANCE_WRONG_STATUS']);

      const started = await ok<WorkOrderDetail>(
        owner.post(`/maintenance/work-orders/${order.id}/start`, {}),
      );
      expect(started).toMatchObject({ status: 'IN_PROGRESS', unit: { status: 'MAINTENANCE' } });
      expect(started.startedAt).toBeTruthy();
      expect(await statusOf(first.id)).toBe('MAINTENANCE');
      // Once work has started the unit is not promised for any date.
      const both = await ok(book('2027-06-01', '2027-06-02'), 201);
      expect(both.items[0]!.allocations[0]!.assetId).toBe(second.id);
      const refused = await book('2027-06-01', '2027-06-02');
      expect([refused.status, codeOf(refused)]).toEqual([409, 'NOT_AVAILABLE']);
      // Only a scheduled order can be changed.
      expect(
        (await owner.patch(`/maintenance/work-orders/${order.id}`, { title: 'Other' })).status,
      ).toBe(409);

      // Costs are exact amounts and add up.
      await ok(
        owner.post(`/maintenance/work-orders/${order.id}/costs`, {
          type: 'PARTS',
          description: 'Brake pads',
          amount: '1850.50',
        }),
        201,
      );
      const withCosts = await ok<WorkOrderDetail>(
        owner.post(`/maintenance/work-orders/${order.id}/costs`, {
          type: 'LABOR',
          description: 'Two hours',
          amount: '600',
        }),
        201,
      );
      expect(withCosts.totalCost).toBe('2450.50');
      const wrong = await owner.post(`/maintenance/work-orders/${order.id}/costs`, {
        type: 'OTHER',
        description: 'Typo',
        amount: '-5',
      });
      expect(paths(wrong)).toContain('amount');
      const typo = withCosts.costs.find((cost) => cost.description === 'Two hours')!;
      const fewer = await ok<WorkOrderDetail>(
        owner.delete(`/maintenance/work-orders/${order.id}/costs/${typo.id}`),
      );
      expect(fewer.totalCost).toBe('1850.50');

      const done = await ok<WorkOrderDetail>(
        owner.post(`/maintenance/work-orders/${order.id}/complete`, {
          outcome: 'RETURNED_TO_SERVICE',
          workDone: 'New pads fitted, test drive fine.',
          conditionAfter: 'GOOD',
        }),
      );
      expect(done).toMatchObject({
        status: 'COMPLETED',
        outcome: 'RETURNED_TO_SERVICE',
        conditionAfter: 'GOOD',
        unit: { status: 'AVAILABLE' },
      });
      expect(done.downtimeMinutes).toBeGreaterThanOrEqual(0);
      expect(await statusOf(first.id)).toBe('AVAILABLE');
      // The time kept for the work is free again, and so is the car.
      const again = await ok(book('2027-06-01', '2027-06-02'), 201);
      expect(again.items[0]!.allocations[0]!.assetId).toBe(first.id);

      const settled = await ok<MaintenanceRequestInfo>(
        owner.get(`/maintenance/requests/${reported.id}`),
      );
      expect(settled).toMatchObject({
        status: 'RESOLVED',
        resolution: 'New pads fitted, test drive fine.',
      });

      const history = await ok<UnitMaintenanceHistory>(
        owner.get(`/maintenance/history?assetId=${first.id}`),
      );
      expect(history).toMatchObject({ totalCost: '1850.50', unit: { id: first.id } });
      expect(history.workOrders.map((row) => row.number)).toEqual(['WO-000001']);
      const overview = await ok<MaintenanceOverview>(owner.get('/maintenance/overview'));
      expect(overview).toMatchObject({
        openRequests: 0,
        scheduled: 0,
        inProgress: 0,
        unitsOutOfService: 0,
        costThisMonth: '1850.50',
        currency: 'PHP',
      });
      // The status changes are in the asset's own history, like a change made by hand.
      const moves = await t.platform.inventoryMovement.findMany({
        where: { assetId: first.id, type: 'ASSET_STATUS_CHANGED' },
        orderBy: { createdAt: 'asc' },
      });
      expect(moves.map((move) => move.details)).toEqual([
        { from: 'AVAILABLE', to: 'MAINTENANCE' },
        { from: 'MAINTENANCE', to: 'AVAILABLE' },
      ]);
    });

    it('refuses to take a booked unit out of service, and says which booking is in the way', async () => {
      const { owner, assets, book } = await business('Busy Rentals');
      const taken = await ok(book('2027-04-05', '2027-04-07'), 201);
      const assetId = taken.items[0]!.allocations[0]!.assetId!;
      const other = assets.find((asset) => asset.id !== assetId)!;

      const refused = await owner.post(
        '/maintenance/work-orders',
        plan(assetId, '2027-04-06', '2027-04-08'),
      );
      expect([refused.status, codeOf(refused)]).toEqual([409, 'MAINTENANCE_UNIT_BOOKED']);
      expect(refused.body.error?.message).toContain(taken.reference);
      expect(await t.platform.maintenanceWorkOrder.count({ where: { assetId } })).toBe(0);

      // Work that leaves the unit on the floor is planned freely.
      const light = await created<WorkOrderDetail>(
        owner,
        '/maintenance/work-orders',
        plan(assetId, '2027-04-06', '2027-04-08', { outOfService: false, type: 'INSPECTION' }),
      );
      expect(light).toMatchObject({ outOfService: false, notReserved: false });
      expect(light.upcomingBookings).toMatchObject([
        { bookingId: taken.id, reference: taken.reference },
      ]);
      // Starting and finishing it never touches the unit's status.
      await ok(owner.post(`/maintenance/work-orders/${light.id}/start`, {}), 200);
      const finished = await ok<WorkOrderDetail>(
        owner.post(`/maintenance/work-orders/${light.id}/complete`, {
          outcome: 'RETURNED_TO_SERVICE',
          workDone: 'Looked over, all fine.',
        }),
      );
      expect(finished).toMatchObject({ unit: { status: 'AVAILABLE' }, downtimeMinutes: null });

      // Moving a planned order onto a booking is refused too, and it stays where it was.
      const planned = await created<WorkOrderDetail>(
        owner,
        '/maintenance/work-orders',
        plan(other.id, '2027-04-10', '2027-04-11'),
      );
      const second = await ok(book('2027-04-05', '2027-04-07'), 201);
      expect(second.items[0]!.allocations[0]!.assetId).toBe(other.id);
      const moved = await owner.patch(`/maintenance/work-orders/${planned.id}`, {
        plannedStart: at('2027-04-06'),
        plannedEnd: at('2027-04-08'),
      });
      expect([moved.status, codeOf(moved)]).toEqual([409, 'MAINTENANCE_UNIT_BOOKED']);
      const shifted = await ok<WorkOrderDetail>(
        owner.patch(`/maintenance/work-orders/${planned.id}`, {
          plannedStart: at('2027-04-12'),
          plannedEnd: at('2027-04-13'),
          priority: 'URGENT',
        }),
      );
      expect(shifted).toMatchObject({
        priority: 'URGENT',
        plannedStart: '2027-04-12T01:00:00.000Z',
      });
      // The old time is free again; the new one is not.
      const blocks = await t.platform.bookingAllocation.findMany({
        where: { assetId: other.id, kind: 'BLOCK', active: true },
      });
      expect(blocks.map((block) => block.startsAt.toISOString())).toEqual([
        '2027-04-12T01:00:00.000Z',
      ]);
    });

    it('puts the unit back as it was when work is cancelled, and frees its time', async () => {
      const { owner, assets, statusOf } = await business('Cancel Rentals');
      const asset = assets[0]!;
      const order = await created<WorkOrderDetail>(
        owner,
        '/maintenance/work-orders',
        plan(asset.id, '2027-04-05', '2027-04-07'),
      );
      await ok(owner.post(`/maintenance/work-orders/${order.id}/start`, {}), 200);
      expect(await statusOf(asset.id)).toBe('MAINTENANCE');
      // Two pieces of work cannot both hold one unit out of service.
      const rival = await owner.post(
        '/maintenance/work-orders',
        plan(asset.id, '2027-05-05', '2027-05-06'),
      );
      expect(rival.status).toBe(201);
      const clash = await owner.post(`/maintenance/work-orders/${rival.body.data.id}/start`, {});
      expect(clash.status).toBe(409);

      expect(paths(await owner.post(`/maintenance/work-orders/${order.id}/cancel`, {}))).toContain(
        'reason',
      );
      const cancelled = await ok<WorkOrderDetail>(
        owner.post(`/maintenance/work-orders/${order.id}/cancel`, { reason: 'Parts not in' }),
      );
      expect(cancelled).toMatchObject({
        status: 'CANCELLED',
        cancelReason: 'Parts not in',
        unit: { status: 'AVAILABLE' },
      });
      expect(await statusOf(asset.id)).toBe('AVAILABLE');
      expect(
        await t.platform.bookingAllocation.count({
          where: { assetId: asset.id, kind: 'BLOCK', active: true },
        }),
      ).toBe(1); // only the rival order's block is left
      expect(
        (await owner.post(`/maintenance/work-orders/${order.id}/cancel`, { reason: 'Again' }))
          .status,
      ).toBe(409);
    });

    it('retires an asset that cannot be repaired, and leaves a unit out of service when asked', async () => {
      const { owner, assets, statusOf } = await business('Write-off Rentals');
      const [first, second] = assets as [(typeof assets)[0], (typeof assets)[0]];
      const schedule = await created<MaintenanceScheduleInfo>(owner, '/maintenance/schedules', {
        assetId: first.id,
        title: 'Oil change',
        intervalDays: 90,
        nextDueOn: '2027-09-01',
      });
      const order = await created<WorkOrderDetail>(
        owner,
        '/maintenance/work-orders',
        plan(first.id, '2027-04-05', '2027-04-06'),
      );
      await ok(owner.post(`/maintenance/work-orders/${order.id}/start`, {}), 200);
      const retired = await ok<WorkOrderDetail>(
        owner.post(`/maintenance/work-orders/${order.id}/complete`, {
          outcome: 'RETIRED',
          workDone: 'Engine seized; not worth repairing.',
        }),
      );
      expect(retired).toMatchObject({ outcome: 'RETIRED', unit: { status: 'RETIRED' } });
      const row = await t.platform.asset.findUniqueOrThrow({ where: { id: first.id } });
      expect(row.retiredAt).toBeTruthy();
      expect(row.retirementReason).toContain('Engine seized');
      const schedules = await ok<MaintenanceScheduleInfo[]>(owner.get('/maintenance/schedules'));
      expect(schedules.find((item) => item.id === schedule.id)).toMatchObject({ active: false });
      // Nothing more can be planned for it.
      expect(
        paths(
          await owner.post('/maintenance/work-orders', plan(first.id, '2027-05-01', '2027-05-02')),
        ),
      ).toContain('assetId');

      const other = await created<WorkOrderDetail>(
        owner,
        '/maintenance/work-orders',
        plan(second.id, '2027-04-05', '2027-04-06'),
      );
      await ok(owner.post(`/maintenance/work-orders/${other.id}/start`, {}), 200);
      const waiting = await ok<WorkOrderDetail>(
        owner.post(`/maintenance/work-orders/${other.id}/complete`, {
          outcome: 'STILL_OUT_OF_SERVICE',
          workDone: 'Waiting for a part.',
        }),
      );
      expect(waiting).toMatchObject({ status: 'COMPLETED', unit: { status: 'MAINTENANCE' } });
      expect(await statusOf(second.id)).toBe('MAINTENANCE');
    });

    it('turns damage found at a return into a request, once', async () => {
      const { owner, tenantId, assets, book } = await business('Damage Rentals');
      const booking = await ok(book('2027-04-05', '2027-04-07'), 201);
      await ok(owner.post(`/bookings/${booking.id}/confirm`, {}), 200);
      const ready = await ok<CheckOutReadiness>(owner.get(`/bookings/${booking.id}/check-out`));
      expect(ready.problems).toEqual([]);
      const rental = await created<{
        id: string;
        items: { id: string; asset: { id: string } }[];
      }>(owner, '/rentals', { bookingId: booking.id, withoutContract: true });
      const item = rental.items[0]!;
      await ok(
        owner.post(`/rentals/${rental.id}/check-in`, {
          items: [
            {
              rentalItemId: item.id,
              condition: 'FAIR',
              assetStatus: 'DAMAGED',
              checklist: [],
              damages: [{ severity: 'MODERATE', description: 'Dent on the left door' }],
            },
          ],
        }),
        200,
      );
      const damage = await t.platform.damageReport.findFirstOrThrow({ where: { tenantId } });
      const raised = await created<MaintenanceRequestInfo>(owner, '/maintenance/requests', {
        damageReportId: damage.id,
        title: 'Dent on the left door',
      });
      expect(raised).toMatchObject({
        source: 'DAMAGE_REPORT',
        damageReportId: damage.id,
        unit: { id: item.asset.id, status: 'DAMAGED' },
      });
      expect(
        (
          await owner.post('/maintenance/requests', {
            damageReportId: damage.id,
            title: 'Same again',
          })
        ).status,
      ).toBe(409);
      // Naming a unit as well makes no sense.
      expect(
        paths(
          await owner.post('/maintenance/requests', {
            damageReportId: damage.id,
            assetId: assets[0]!.id,
            title: 'Both',
          }),
        ),
      ).toContain('damageReportId');

      // Repairing a damaged asset brings it back into service and settles the damage report.
      const order = await created<WorkOrderDetail>(owner, '/maintenance/work-orders', {
        requestId: raised.id,
        title: 'Panel beating',
        plannedStart: at('2027-04-10'),
        plannedEnd: at('2027-04-11'),
      });
      await ok(owner.post(`/maintenance/work-orders/${order.id}/start`, {}), 200);
      await ok(
        owner.post(`/maintenance/work-orders/${order.id}/complete`, {
          outcome: 'RETURNED_TO_SERVICE',
          workDone: 'Dent removed and resprayed.',
        }),
        200,
      );
      expect(
        (await t.platform.asset.findUniqueOrThrow({ where: { id: item.asset.id } }))
          .operationalStatus,
      ).toBe('AVAILABLE');
      expect(
        (await t.platform.damageReport.findUniqueOrThrow({ where: { id: damage.id } })).status,
      ).toBe('RESOLVED');
    });
  });

  // -------------------------------------------------------------------------
  describe('preventive schedules', () => {
    it('raises one work order when a schedule comes due, and moves on when it is done', async () => {
      const { owner, tenantId, assets, book } = await business('Schedule Rentals');
      const [first, second] = assets as [(typeof assets)[0], (typeof assets)[0]];
      const soon = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const far = new Date(Date.now() + 200 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

      const due = await created<MaintenanceScheduleInfo>(owner, '/maintenance/schedules', {
        assetId: first.id,
        title: 'Quarterly service',
        instructions: 'Oil, filters, tyres.',
        intervalDays: 90,
        durationMinutes: 180,
        leadDays: 7,
        nextDueOn: soon,
      });
      const notYet = await created<MaintenanceScheduleInfo>(owner, '/maintenance/schedules', {
        assetId: second.id,
        title: 'Annual check',
        intervalDays: 365,
        nextDueOn: far,
      });
      expect(due).toMatchObject({ active: true, openWorkOrder: null, nextDueOn: soon });

      await raiseDueWorkOrders(t.platform);
      // Running it again changes nothing: one schedule, one open work order.
      await raiseDueWorkOrders(t.platform);
      const raised = await t.platform.maintenanceWorkOrder.findMany({ where: { tenantId } });
      expect(raised).toHaveLength(1);
      expect(raised[0]).toMatchObject({
        scheduleId: due.id,
        assetId: first.id,
        type: 'PREVENTIVE',
        status: 'SCHEDULED',
        title: 'Quarterly service',
        instructions: 'Oil, filters, tyres.',
      });
      expect(raised[0]!.blockId).toBeTruthy();
      expect(raised[0]!.plannedEnd.getTime() - raised[0]!.plannedStart.getTime()).toBe(
        180 * 60_000,
      );
      const listed = await ok<MaintenanceScheduleInfo[]>(owner.get('/maintenance/schedules'));
      expect(listed.find((item) => item.id === due.id)!.openWorkOrder).toMatchObject({
        id: raised[0]!.id,
        status: 'SCHEDULED',
      });
      expect(listed.find((item) => item.id === notYet.id)!.openWorkOrder).toBeNull();
      // A schedule with open work cannot be removed, or raised twice.
      expect((await owner.delete(`/maintenance/schedules/${due.id}`)).status).toBe(409);
      expect((await owner.post(`/maintenance/schedules/${due.id}/raise`, {})).status).toBe(409);

      await ok(owner.post(`/maintenance/work-orders/${raised[0]!.id}/start`, {}), 200);
      await ok(
        owner.post(`/maintenance/work-orders/${raised[0]!.id}/complete`, {
          outcome: 'RETURNED_TO_SERVICE',
          workDone: 'Serviced.',
        }),
        200,
      );
      const after = (await ok<MaintenanceScheduleInfo[]>(owner.get('/maintenance/schedules'))).find(
        (item) => item.id === due.id,
      )!;
      const today = new Date();
      expect(after.lastDoneOn).toBeTruthy();
      const next = new Date(`${after.nextDueOn}T00:00:00Z`).getTime();
      const last = new Date(`${after.lastDoneOn}T00:00:00Z`).getTime();
      expect(next - last).toBe(90 * 24 * 60 * 60 * 1000);
      expect(Math.abs(last - today.getTime())).toBeLessThan(2 * 24 * 60 * 60 * 1000);
      expect(after.openWorkOrder).toBeNull();

      // Raised by hand while the unit is booked for the planned time: the work
      // order exists, but says its time is not reserved.
      const dayOf = (iso: string, add: number) =>
        new Date(new Date(`${iso}T00:00:00Z`).getTime() + add * 86_400_000)
          .toISOString()
          .slice(0, 10);
      await owner.patch(`/maintenance/schedules/${notYet.id}`, { nextDueOn: '2027-07-10' });
      await ok(book('2027-07-09', '2027-07-11'), 201); // takes the first car
      await ok(book('2027-07-09', '2027-07-11'), 201); // takes the second
      const byHand = await created<WorkOrderDetail>(
        owner,
        `/maintenance/schedules/${notYet.id}/raise`,
        {},
      );
      expect(byHand).toMatchObject({
        status: 'SCHEDULED',
        outOfService: true,
        notReserved: true,
        schedule: { id: notYet.id },
      });
      expect(byHand.upcomingBookings).toHaveLength(1);
      // Moving it to a free time reserves it.
      const reserved = await ok<WorkOrderDetail>(
        owner.patch(`/maintenance/work-orders/${byHand.id}`, {
          plannedStart: at(dayOf('2027-07-10', 5)),
          plannedEnd: at(dayOf('2027-07-10', 6)),
        }),
      );
      expect(reserved.notReserved).toBe(false);
      // Cancelling skips this round rather than raising it again at once.
      await ok(
        owner.post(`/maintenance/work-orders/${byHand.id}/cancel`, { reason: 'Skipped this year' }),
        200,
      );
      const skipped = (
        await ok<MaintenanceScheduleInfo[]>(owner.get('/maintenance/schedules'))
      ).find((item) => item.id === notYet.id)!;
      expect(skipped.nextDueOn).toBe('2028-07-09');
      await owner.delete(`/maintenance/schedules/${notYet.id}`).expect(204);
    });
  });

  // -------------------------------------------------------------------------
  describe('resources', () => {
    it('keeps a court under maintenance out of booking and out of hand-over', async () => {
      const { owner, main, customer } = await business('Court Rentals');
      const category = await created<CategoryDetail>(owner, '/categories', {
        name: unique('Courts'),
        inventoryModel: 'RESOURCE',
      });
      const product = await created<ProductDetail>(owner, '/products', {
        categoryId: category.id,
        name: unique('Badminton'),
        inventoryModel: 'RESOURCE',
      });
      await owner.patch(`/products/${product.id}/status`, { status: 'ACTIVE' }).expect(200);
      await owner
        .put(`/products/${product.id}/rates`, { rates: [{ unit: 'HOUR', amount: '200' }] })
        .expect(200);
      const court = await created<{ id: string }>(owner, '/resources', {
        productId: product.id,
        branchId: main.id,
        code: unique('CT').toUpperCase(),
        name: 'Court 1',
      });
      const windows = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
        dayOfWeek,
        opens: '06:00',
        closes: '23:00',
        slotMinutes: 60,
      }));
      await owner.put(`/resources/${court.id}/schedule`, { windows }).expect(200);
      const slot = (date: string, from: string, to: string) => ({
        customerId: customer.id,
        branchId: main.id,
        startsAt: at(date, from),
        endsAt: at(date, to),
        items: [{ productId: product.id }],
      });
      const booked = await created<BookingDetail>(
        owner,
        '/bookings',
        slot('2027-08-02', '18:00', '19:00'),
      );
      await ok(owner.post(`/bookings/${booked.id}/confirm`, {}), 200);

      const order = await created<WorkOrderDetail>(owner, '/maintenance/work-orders', {
        resourceId: court.id,
        type: 'REPAIR',
        title: 'Resurface the floor',
        plannedStart: at('2027-08-01', '08:00'),
        plannedEnd: at('2027-08-01', '12:00'),
      });
      expect(order.unit).toMatchObject({ kind: 'RESOURCE', label: 'Court 1', status: 'ACTIVE' });
      const during = await owner.post('/bookings', slot('2027-08-01', '09:00', '10:00'));
      expect([during.status, codeOf(during)]).toEqual([409, 'NOT_AVAILABLE']);

      const started = await ok<WorkOrderDetail>(
        owner.post(`/maintenance/work-orders/${order.id}/start`, {}),
      );
      expect(started.unit.status).toBe('MAINTENANCE');
      // The booking made earlier is listed as needing the court back…
      expect(started.upcomingBookings).toEqual([]); // …but only within 30 days, and this one is far off.
      // …and cannot be handed over while the court is out of service.
      const ready = await ok<CheckOutReadiness>(owner.get(`/bookings/${booked.id}/check-out`));
      expect(ready.problems.join(' ')).toContain('Court 1 is under maintenance');
      // A resource cannot be retired through a work order.
      expect(
        paths(
          await owner.post(`/maintenance/work-orders/${order.id}/complete`, {
            outcome: 'RETIRED',
            workDone: 'x',
          }),
        ),
      ).toContain('outcome');
      await ok(
        owner.post(`/maintenance/work-orders/${order.id}/complete`, {
          outcome: 'RETURNED_TO_SERVICE',
          workDone: 'Floor resurfaced.',
        }),
        200,
      );
      const after = await ok<CheckOutReadiness>(owner.get(`/bookings/${booked.id}/check-out`));
      expect(after.problems).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  describe('photographs', () => {
    it('stores before and after photographs privately', async () => {
      const { owner, assets, book } = await business('Photo Rentals');
      const order = await created<WorkOrderDetail>(
        owner,
        '/maintenance/work-orders',
        plan(assets[0]!.id, '2027-04-05', '2027-04-06'),
      );
      const announce = { stage: 'BEFORE', fileName: 'dent.png', mimeType: 'image/png' };
      expect(
        paths(
          await owner.post(`/maintenance/work-orders/${order.id}/photos`, {
            ...announce,
            mimeType: 'application/pdf',
            sizeBytes: 10,
          }),
        ),
      ).toContain('mimeType');
      const ticket = await created<MaintenancePhotoTicket>(
        owner,
        `/maintenance/work-orders/${order.id}/photos`,
        { ...announce, sizeBytes: PNG.length },
      );
      // Not listed, and not viewable, until the file has arrived.
      const early = await owner.post(
        `/maintenance/work-orders/${order.id}/photos/${ticket.photoId}/complete`,
        {},
      );
      expect([early.status, codeOf(early)]).toEqual([409, 'MAINTENANCE_UPLOAD_INCOMPLETE']);
      const sent = await request(ticket.upload.url).put('').set(ticket.upload.headers).send(PNG);
      expect(sent.status).toBe(200);
      const withPhoto = await ok<WorkOrderDetail>(
        owner.post(`/maintenance/work-orders/${order.id}/photos/${ticket.photoId}/complete`, {}),
      );
      expect(withPhoto.photos).toMatchObject([
        { id: ticket.photoId, stage: 'BEFORE', fileName: 'dent.png', sizeBytes: PNG.length },
      ]);
      const link = await ok<DownloadLink>(
        owner.post(`/maintenance/work-orders/${order.id}/photos/${ticket.photoId}/view`, {}),
      );
      const fetched = await request(link.url).get('');
      expect(fetched.status).toBe(200);
      expect(Buffer.compare(fetched.body as Buffer, PNG)).toBe(0);

      // The file cannot be reached through the booking document routes.
      await ok(book('2027-06-01', '2027-06-02'), 201);
      const document = await t.platform.document.findFirstOrThrow({
        where: { workOrderId: order.id },
      });
      expect(document).toMatchObject({ kind: 'MAINTENANCE_PHOTO', status: 'READY' });
      expect((await owner.post(`/documents/${document.id}/download`, {})).status).toBe(404);
      expect((await owner.delete(`/documents/${document.id}`)).status).toBe(404);

      const without = await ok<WorkOrderDetail>(
        owner.delete(`/maintenance/work-orders/${order.id}/photos/${ticket.photoId}`),
      );
      expect(without.photos).toEqual([]);
      expect(await t.platform.document.count({ where: { workOrderId: order.id } })).toBe(0);
    });
  });

  // -------------------------------------------------------------------------
  describe('who may do what', () => {
    it('keeps maintenance inside the business, the branch, and the permission', async () => {
      const a = await business('Alpha Maintenance');
      const b = await business('Beta Maintenance');
      const request_ = await created<MaintenanceRequestInfo>(a.owner, '/maintenance/requests', {
        assetId: a.assets[0]!.id,
        title: 'Flat tyre',
      });
      const order = await created<WorkOrderDetail>(
        a.owner,
        '/maintenance/work-orders',
        plan(a.assets[0]!.id, '2027-04-05', '2027-04-06'),
      );
      const schedule = await created<MaintenanceScheduleInfo>(a.owner, '/maintenance/schedules', {
        assetId: a.assets[1]!.id,
        title: 'Service',
        intervalDays: 30,
        nextDueOn: '2027-09-01',
      });

      // Another business sees none of it and cannot act on it.
      expect((await ok<WorkOrderSummary[]>(b.owner.get('/maintenance/work-orders'))).length).toBe(
        0,
      );
      expect(
        (await ok<MaintenanceRequestInfo[]>(b.owner.get('/maintenance/requests'))).length,
      ).toBe(0);
      expect(
        (await ok<MaintenanceScheduleInfo[]>(b.owner.get('/maintenance/schedules'))).length,
      ).toBe(0);
      for (const [method, path, body] of [
        ['get', `/maintenance/work-orders/${order.id}`, undefined],
        ['get', `/maintenance/requests/${request_.id}`, undefined],
        ['post', `/maintenance/work-orders/${order.id}/start`, {}],
        ['post', `/maintenance/work-orders/${order.id}/cancel`, { reason: 'x' }],
        [
          'post',
          `/maintenance/work-orders/${order.id}/costs`,
          { type: 'OTHER', description: 'x', amount: '1' },
        ],
        ['post', `/maintenance/schedules/${schedule.id}/raise`, {}],
        ['delete', `/maintenance/schedules/${schedule.id}`, undefined],
      ] as const) {
        const response =
          method === 'get'
            ? await b.owner.get(path)
            : method === 'delete'
              ? await b.owner.delete(path)
              : await b.owner.post(path, body ?? {});
        expect(response.status, `${method} ${path}`).toBe(404);
      }
      // Nor can it plan work for the other's asset, or hang work on the other's request.
      expect(
        paths(
          await b.owner.post(
            '/maintenance/work-orders',
            plan(a.assets[0]!.id, '2027-05-05', '2027-05-06'),
          ),
        ),
      ).toContain('assetId');
      expect(
        paths(
          await b.owner.post('/maintenance/work-orders', {
            requestId: request_.id,
            title: 'x',
            plannedStart: at('2027-05-05'),
            plannedEnd: at('2027-05-06'),
          }),
        ),
      ).toContain('requestId');
      expect((await b.owner.get(`/maintenance/history?assetId=${a.assets[0]!.id}`)).status).toBe(
        422,
      );
      // Work is assigned only to someone who works here.
      const outsider = await t.platform.tenantMembership.findFirstOrThrow({
        where: { tenantId: b.tenantId },
      });
      expect(
        paths(
          await a.owner.patch(`/maintenance/work-orders/${order.id}`, {
            assignedToId: outsider.userId,
          }),
        ),
      ).toContain('assignedToId');

      // Staff may look; only those trusted with maintenance may change anything.
      const staff = (await inviteAndAccept(t, a.owner, 'STAFF')).browser;
      const cashier = (await inviteAndAccept(t, a.owner, 'CASHIER')).browser;
      expect((await staff.get('/maintenance/work-orders')).status).toBe(200);
      expect((await cashier.get('/maintenance/work-orders')).status).toBe(403);
      expect((await staff.post(`/maintenance/work-orders/${order.id}/start`, {})).status).toBe(403);
      expect(
        (await staff.post('/maintenance/requests', { assetId: a.assets[0]!.id, title: 'x' }))
          .status,
      ).toBe(403);

      // Someone limited to another branch does not see this branch's maintenance.
      await t.platform.subscription.update({
        where: { tenantId: a.tenantId },
        data: { extraBranches: 5 },
      });
      const north = await created<BranchInfo>(a.owner, '/branches', {
        code: 'NORTH',
        name: 'North branch',
      });
      const manager = await inviteAndAccept(t, a.owner, 'INVENTORY_MANAGER');
      await a.owner
        .put(`/members/${manager.membershipId}/branches`, { branchIds: [north.id] })
        .expect(200);
      const limited = new Browser(t);
      await limited.login(manager.email);
      expect((await ok<WorkOrderSummary[]>(limited.get('/maintenance/work-orders'))).length).toBe(
        0,
      );
      expect((await limited.get(`/maintenance/work-orders/${order.id}`)).status).toBe(404);
      expect(
        paths(
          await limited.post(
            '/maintenance/work-orders',
            plan(a.assets[0]!.id, '2027-05-05', '2027-05-06'),
          ),
        ),
      ).toContain('assetId');
    });

    it('rejects requests that do not name exactly one unit, or a sensible time', async () => {
      const { owner, assets } = await business('Strict Maintenance');
      const asset = assets[0]!;
      expect(paths(await owner.post('/maintenance/requests', { title: 'No unit' }))).toContain(
        'assetId',
      );
      expect(
        paths(
          await owner.post('/maintenance/work-orders', {
            assetId: asset.id,
            resourceId: asset.id,
            title: 'Both',
            plannedStart: at('2027-04-05'),
            plannedEnd: at('2027-04-06'),
          }),
        ),
      ).toContain('assetId');
      expect(
        paths(
          await owner.post('/maintenance/work-orders', plan(asset.id, '2027-04-06', '2027-04-05')),
        ),
      ).toContain('plannedEnd');
      expect(
        paths(
          await owner.post('/maintenance/schedules', {
            assetId: asset.id,
            title: 'Bad',
            intervalDays: 0,
            nextDueOn: '2027-02-30',
          }),
        ).sort(),
      ).toEqual(['intervalDays', 'nextDueOn']);
    });
  });
});
