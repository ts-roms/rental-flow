/**
 * The workshop: a repair waiting on the damaged car, a lens being repaired
 * now, finished jobs from earlier in the quarter, requests nobody has picked
 * up yet, and a court kept free for a tournament.
 */
import { DAY_MS, HOUR_MS } from './clock.js';
import type { ProductKey } from './content.js';
import type { SeededBooking, World } from './lifecycle.js';
import { describeError, note, say } from './log.js';
import type { Plan } from './plan.js';

export interface MaintenanceResult {
  requests: number;
  workOrders: number;
  blocks: number;
}

export async function runMaintenance(
  world: World,
  plan: Plan,
  bookings: readonly SeededBooking[],
): Promise<MaintenanceResult> {
  const { team, platform, catalogue, clock } = world;
  const now = clock.now.getTime();
  const result: MaintenanceResult = { requests: 0, workOrders: 0, blocks: 0 };
  const stockroom = team.staff.inventory.api;
  const unitOf = (product: ProductKey, index: number) => {
    const unit = catalogue.products[product].units[index];
    if (!unit) throw new Error(`${product} has no unit ${index}`);
    return unit;
  };
  const attempt = async (label: string, work: () => Promise<void>): Promise<void> => {
    try {
      await work();
    } catch (error) {
      note(`Maintenance "${label}" failed: ${describeError(error)}`);
    }
  };

  // 1. The car that came back damaged: reported from the return, repair scheduled.
  await attempt('repair of the damaged car', async () => {
    const story = bookings.find((each) => each.plan.key === 'story-damaged-car');
    if (!story?.rentalId) throw new Error('the damaged-car rental was not created');
    const manager = team.staff.managerMain.api;
    const rental = await manager.rentals.get(story.rentalId);
    const damage = rental.inspections.flatMap((inspection) => inspection.damages)[0];
    if (!damage) throw new Error('the return recorded no damage report');
    const request = await manager.maintenance.requests.create({
      damageReportId: damage.id,
      title: 'Repair rear bumper',
      description:
        'Dent and deep scratches on the rear bumper, left side. Body shop quote requested.',
      priority: 'HIGH',
    });
    result.requests += 1;
    const returned = rental.returnedAt ? new Date(rental.returnedAt) : clock.now;
    await platform.dateMaintenanceRequest(team.tenantId, request.id, {
      createdAt: new Date(returned.getTime() + HOUR_MS),
    });
    const order = await stockroom.maintenance.workOrders.create({
      requestId: request.id,
      type: 'REPAIR',
      priority: 'HIGH',
      title: 'Body shop: rear bumper repair and repaint',
      instructions: 'Bring to the accredited body shop. Check the parking sensors after refitting.',
      outOfService: true,
      plannedStart: clock.at(1, '09:00').toISOString(),
      plannedEnd: clock.at(3, '17:00').toISOString(),
    });
    result.workOrders += 1;
    await platform.dateWorkOrder(team.tenantId, order.id, {
      createdAt: new Date(Math.min(returned.getTime() + DAY_MS, now - HOUR_MS)),
    });
  });

  // 2. Jobs finished earlier in the quarter.
  const finished: {
    label: string;
    product: ProductKey;
    unit: number;
    resource?: boolean;
    type: 'PREVENTIVE' | 'CLEANING' | 'INSPECTION';
    title: string;
    workDone: string;
    daysAgo: number;
    hours: number;
    costs: { type: 'LABOR' | 'PARTS' | 'EXTERNAL'; description: string; amount: string }[];
  }[] = [
    {
      label: 'preventive maintenance of a car',
      product: 'innova',
      unit: 0,
      type: 'PREVENTIVE',
      title: 'Preventive maintenance: 40,000 km service',
      workDone: 'Changed engine oil, oil filter and air filter. Rotated tyres. Brake pads at 60%.',
      daysAgo: 58,
      hours: 5,
      costs: [
        { type: 'PARTS', description: 'Engine oil, oil filter, air filter', amount: '3850' },
        { type: 'LABOR', description: 'Service labour', amount: '1500' },
      ],
    },
    {
      label: 'dry cleaning of a gown',
      product: 'terno',
      unit: 0,
      type: 'CLEANING',
      title: 'Dry cleaning and pressing',
      workDone: 'Dry cleaned and pressed. Re-stitched two loose beads on the left sleeve.',
      daysAgo: 12,
      hours: 26,
      costs: [{ type: 'EXTERNAL', description: 'Dry cleaning service', amount: '650' }],
    },
    {
      label: 'inspection of the basketball court',
      product: 'basketball',
      unit: 0,
      resource: true,
      type: 'INSPECTION',
      title: 'Quarterly court inspection',
      workDone: 'Floor, rims and scoreboard checked. Replaced one net. No other findings.',
      daysAgo: 41,
      hours: 2,
      costs: [{ type: 'PARTS', description: 'Basketball net', amount: '280' }],
    },
  ];
  for (const job of finished) {
    await attempt(job.label, async () => {
      const unit = unitOf(job.product, job.unit);
      // Recorded as work done between rentals: the unit was not taken out of service for it.
      const order = await stockroom.maintenance.workOrders.create({
        ...(job.resource ? { resourceId: unit.id } : { assetId: unit.id }),
        type: job.type,
        priority: 'NORMAL',
        title: job.title,
        outOfService: false,
        plannedStart: new Date(now + 5 * 60_000).toISOString(),
        plannedEnd: new Date(now + 5 * 60_000 + job.hours * HOUR_MS).toISOString(),
      });
      await stockroom.maintenance.workOrders.start(order.id);
      for (const cost of job.costs) await stockroom.maintenance.workOrders.addCost(order.id, cost);
      await stockroom.maintenance.workOrders.complete(order.id, {
        outcome: 'RETURNED_TO_SERVICE',
        workDone: job.workDone,
      });
      result.workOrders += 1;
      const startedAt = new Date(now - job.daysAgo * DAY_MS);
      await platform.dateWorkOrder(team.tenantId, order.id, {
        createdAt: new Date(startedAt.getTime() - 2 * DAY_MS),
        startedAt,
        completedAt: new Date(startedAt.getTime() + job.hours * HOUR_MS),
      });
    });
  }

  // 3. A lens in the workshop right now.
  await attempt('lens repair in progress', async () => {
    const lens = unitOf(plan.special.lensInWorkshop.product, plan.special.lensInWorkshop.unit);
    const manager = team.staff.managerSecond.api;
    const request = await manager.maintenance.requests.create({
      assetId: lens.id,
      title: 'Autofocus hunts at 70 mm',
      description:
        'Customer reported slow, hunting autofocus at the long end. Reproduced at the counter.',
      priority: 'HIGH',
    });
    result.requests += 1;
    const order = await stockroom.maintenance.workOrders.create({
      requestId: request.id,
      type: 'REPAIR',
      priority: 'HIGH',
      title: 'Service centre: autofocus calibration',
      instructions: 'Send to the authorised service centre with the test shots.',
      outOfService: true,
      plannedStart: new Date(now + 60_000).toISOString(),
      plannedEnd: clock.at(4, '17:00').toISOString(),
    });
    await stockroom.maintenance.workOrders.start(order.id);
    await stockroom.maintenance.workOrders.addCost(order.id, {
      type: 'EXTERNAL',
      description: 'Diagnostic fee, service centre',
      amount: '1200',
    });
    result.workOrders += 1;
    await platform.dateMaintenanceRequest(team.tenantId, request.id, {
      createdAt: new Date(now - 26 * HOUR_MS),
    });
    await platform.dateWorkOrder(team.tenantId, order.id, {
      createdAt: new Date(now - 24 * HOUR_MS),
      startedAt: new Date(now - 18 * HOUR_MS),
    });
  });

  // 4. Requests nobody has picked up yet.
  const open: {
    product: ProductKey;
    unit: number;
    resource?: boolean;
    title: string;
    description: string;
    priority: 'LOW' | 'NORMAL';
    hoursAgo: number;
  }[] = [
    {
      product: 'barong',
      unit: 1,
      title: 'Loose button on the left cuff',
      description:
        'Noticed while pressing after the last rental. Needs re-stitching before the next one.',
      priority: 'LOW',
      hoursAgo: 50,
    },
    {
      product: 'badminton',
      unit: 1,
      resource: true,
      title: 'Net post wobbles',
      description:
        'The post nearest the wall moves when the net is tightened. Players complained twice this week.',
      priority: 'NORMAL',
      hoursAgo: 20,
    },
  ];
  for (const each of open) {
    await attempt(each.title, async () => {
      const unit = unitOf(each.product, each.unit);
      const reporter =
        catalogue.products[each.product].spec.branch === 'main'
          ? team.staff.managerMain
          : team.staff.managerSecond;
      const request = await reporter.api.maintenance.requests.create({
        ...(each.resource ? { resourceId: unit.id } : { assetId: unit.id }),
        title: each.title,
        description: each.description,
        priority: each.priority,
      });
      result.requests += 1;
      await platform.dateMaintenanceRequest(team.tenantId, request.id, {
        createdAt: new Date(now - each.hoursAgo * HOUR_MS),
      });
    });
  }

  // 5. A service schedule, so the next preventive job raises itself.
  await attempt('service schedule', async () => {
    await stockroom.maintenance.schedules.create({
      assetId: unitOf('vios', 0).id,
      title: 'Preventive maintenance service',
      instructions: 'Oil and filters, tyre rotation, brake check.',
      type: 'PREVENTIVE',
      intervalDays: 90,
      durationMinutes: 300,
      outOfService: false,
      leadDays: 7,
      nextDueOn: clock.date(60),
    });
  });

  // 6. The basketball court is kept free for a private tournament.
  await attempt('court time block', async () => {
    const block = plan.special.courtBlock;
    await team.staff.managerSecond.api.availability.blocks.create({
      resourceId: unitOf(block.product, block.unit).id,
      startsAt: block.start.toISOString(),
      endsAt: block.end.toISOString(),
      reason: 'Barangay inter-color tournament (private event)',
    });
    result.blocks += 1;
  });

  say(
    `  ${result.requests} maintenance requests, ${result.workOrders} work orders, ${result.blocks} time block, 1 service schedule.`,
  );
  return result;
}
