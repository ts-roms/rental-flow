/**
 * What the online customer does on the public site: asks for bookings, cancels
 * one, and sends the business requests that wait for an answer.
 */
import { ApiError } from '@rentflow/sdk';
import { BookingErrorCodes, type PortalBookingDetail } from '@rentflow/types';
import { DAY_MS, HOUR_MS } from './clock.js';
import type { SeededBooking, World } from './lifecycle.js';
import { describeError, note, say } from './log.js';
import type { OnlinePlan } from './plan.js';

export interface PortalResult {
  online: number;
  requests: number;
}

async function ask(world: World, plan: OnlinePlan): Promise<PortalBookingDetail> {
  const product = world.catalogue.products[plan.product];
  const portal = world.customers.portalSession.api.portal(world.team.slug);
  for (let shiftDays = 0; ; shiftDays += 1) {
    try {
      return await portal.bookings.create({
        branchId: product.branchId,
        startsAt: new Date(plan.start.getTime() + shiftDays * DAY_MS).toISOString(),
        endsAt: new Date(plan.end.getTime() + shiftDays * DAY_MS).toISOString(),
        items: [{ productId: product.id, quantity: plan.quantity }],
        customerNote: plan.note,
        acceptPolicies: true,
      });
    } catch (error) {
      const movable =
        error instanceof ApiError &&
        (error.code === BookingErrorCodes.NOT_AVAILABLE ||
          error.code === BookingErrorCodes.RULES_BROKEN);
      // A closed day or a holiday, which depends on the day the seed runs: try the next day.
      if (!movable || shiftDays >= 6) throw error;
    }
  }
}

export async function runPortal(
  world: World,
  online: readonly OnlinePlan[],
  staffBookings: readonly SeededBooking[],
): Promise<PortalResult> {
  const { team, platform, customers } = world;
  const portal = customers.portalSession.api.portal(team.slug);
  const result: PortalResult = { online: 0, requests: 0 };
  const made = new Map<string, PortalBookingDetail>();

  for (const plan of online) {
    try {
      const booking = await ask(world, plan);
      made.set(plan.key, booking);
      result.online += 1;
      const decidedAt = new Date(plan.createdAt.getTime() + 2 * HOUR_MS);
      const manager =
        world.catalogue.products[plan.product].spec.branch === 'main'
          ? team.staff.managerMain
          : team.staff.managerSecond;
      if (plan.then === 'confirm') {
        await manager.api.bookings.confirm(booking.id);
      } else if (plan.then === 'customer-cancels') {
        await portal.bookings.cancel(booking.id, { reason: 'The shoot was called off' });
      }
      await platform.dateBooking(team.tenantId, booking.id, {
        createdAt: plan.createdAt,
        confirmedAt: plan.then === 'confirm' ? decidedAt : null,
        closedAt: plan.then === 'customer-cancels' ? decidedAt : null,
      });
    } catch (error) {
      note(`Online booking "${plan.key}" failed: ${describeError(error)}`);
    }
  }

  // Requests from the customer's account. Two wait for an answer; one has been answered.
  const send = async (label: string, work: () => Promise<unknown>): Promise<void> => {
    try {
      await work();
      result.requests += 1;
    } catch (error) {
      note(`Customer request "${label}" failed: ${describeError(error)}`);
    }
  };
  const answered = await portal.requests
    .create({
      type: 'SUPPORT',
      message: 'Do you deliver tables and chairs to Marikina, and how much is the delivery fee?',
    })
    .catch((error: unknown) => {
      note(`Customer request "support" failed: ${describeError(error)}`);
      return null;
    });
  if (answered) {
    result.requests += 1;
    try {
      await team.staff.managerMain.api.customerRequests.answer(answered.id, {
        outcome: 'RESOLVED',
        response:
          'Yes, we deliver anywhere in Metro Manila for a flat PHP 800, which covers pick-up after your event. Add "Delivery and pick-up" when you book.',
      });
    } catch (error) {
      note(`Answering the customer's question failed: ${describeError(error)}`);
    }
  }
  const carOut = staffBookings.find((each) => each.plan.key === 'out-online-customer-car');
  if (carOut?.rentalId) {
    await send('extension', () =>
      portal.requests.create({
        type: 'EXTENSION',
        bookingId: carOut.id,
        message: 'We would like to stay one more night. Can I return the car a day later?',
        requestedEndsAt: new Date(carOut.plan.end.getTime() + DAY_MS).toISOString(),
      }),
    );
  }
  const carAhead = made.get('online-car');
  if (carAhead) {
    await send('reschedule', () =>
      portal.requests.create({
        type: 'RESCHEDULE',
        bookingId: carAhead.id,
        message: 'Can we move the pick-up to the afternoon? Our flight lands at noon.',
        requestedStartsAt: new Date(Date.parse(carAhead.startsAt) + 5 * HOUR_MS).toISOString(),
        requestedEndsAt: new Date(Date.parse(carAhead.endsAt) + 5 * HOUR_MS).toISOString(),
      }),
    );
  }
  say(
    `  ${result.online} bookings asked for on the public site, ${result.requests} customer requests.`,
  );
  return result;
}
