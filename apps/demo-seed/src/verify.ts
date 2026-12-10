/**
 * Reads the finished demo back through the API, signed in as its owner, and
 * checks that the figures different screens show agree with each other.
 */
import type { BookingStatus } from '@rentflow/types';
import type { World } from './lifecycle.js';
import { describeError, note, say } from './log.js';

const STATUSES: readonly BookingStatus[] = [
  'PENDING',
  'CONFIRMED',
  'CHECKED_OUT',
  'COMPLETED',
  'CANCELLED',
  'REJECTED',
  'EXPIRED',
  'NO_SHOW',
];

export interface Verification {
  /** Checks that failed. Empty when everything agrees. */
  problems: string[];
}

/** Asks the assistant two questions and refreshes its recommendations, so that screen has content. */
export async function useAssistant(world: World): Promise<void> {
  const { api } = world.team.owner;
  try {
    const status = await api.ai.status();
    if (!status.enabled) {
      note('The assistant is switched off on this stack; no conversation was created.');
      return;
    }
    const first = await api.ai.chat({ message: 'Which rentals are overdue right now?' });
    await api.ai.chat({
      conversationId: first.conversation.id,
      message: 'How much revenue did we make this month?',
    });
    const recommendations = await api.ai.recommendations.refresh();
    say(`  Assistant: 1 conversation, ${recommendations.length} recommendations.`);
  } catch (error) {
    note(`The assistant could not be used: ${describeError(error)}`);
  }
}

export async function verify(world: World): Promise<Verification> {
  const { api } = world.team.owner;
  const { clock } = world;
  const problems: string[] = [];
  const check = (ok: boolean, what: string): void => {
    if (!ok) problems.push(what);
  };
  const range = { from: clock.date(-100), to: clock.today };

  const byStatus: string[] = [];
  let total = 0;
  for (const status of STATUSES) {
    const { pagination } = await api.bookings.list({ status, pageSize: 1 });
    total += pagination.total;
    if (pagination.total > 0) byStatus.push(`${status} ${pagination.total}`);
  }
  say(`  Bookings: ${total} (${byStatus.join(', ')})`);
  check(total > 0, 'There are no bookings.');

  const metrics = await api.reports.metrics();
  const summary = await api.finance.summary(range);
  const trial = await api.finance.trialBalance();
  const bookings = await api.reports.bookings(range);
  const rentals = await api.reports.rentals(range);
  const financial = await api.reports.financial(range);
  const customers = await api.customers.list({ pageSize: 1 });
  const payments = await api.payments.list({ pageSize: 1 });
  const refunds = await api.refunds.list({ pageSize: 1 });

  say(
    `  Dashboard: ${metrics.rentals?.active ?? '?'} rentals out, ${metrics.rentals?.overdue ?? '?'} overdue, ` +
      `${metrics.bookings?.pending ?? '?'} bookings waiting, ${metrics.bookings?.upcoming ?? '?'} upcoming, ` +
      `${metrics.customers?.total ?? '?'} customers.`,
  );
  say(
    `  Money (${summary.currency}): collected ${summary.collections.total} in ${payments.pagination.total} payments, ` +
      `refunded ${summary.refunds.total} in ${refunds.pagination.total} refunds, revenue ${summary.revenue.total}, ` +
      `deposits held ${summary.deposits.heldNow}, outstanding ${summary.outstanding.total}.`,
  );
  say(
    `  Reports: ${bookings.created} bookings created and ${rentals.handedOver} rentals handed over in the last 100 days, ` +
      `${rentals.returnedLate} returned late, ${rentals.damageReports} damage reports.`,
  );
  say(
    `  Ledger: debits ${trial.totalDebit}, credits ${trial.totalCredit}, ${trial.balanced ? 'balanced' : 'NOT BALANCED'}.`,
  );

  check(trial.balanced, 'The trial balance does not balance.');
  check(trial.totalDebit === trial.totalCredit, 'Ledger debits and credits differ.');
  check(Number(summary.collections.total) > 0, 'The finance summary shows no collections.');
  check(Number(summary.revenue.total) > 0, 'The finance summary shows no revenue.');
  check(bookings.created > 0, 'The bookings report is empty.');
  check(rentals.handedOver > 0, 'The rentals report is empty.');
  check(customers.pagination.total > 0, 'There are no customers.');
  check((metrics.rentals?.active ?? 0) > 0, 'The dashboard shows no rentals out.');
  check((metrics.rentals?.overdue ?? 0) > 0, 'The dashboard shows no overdue rental.');
  if (metrics.money) {
    check(
      metrics.money.depositsHeld === summary.deposits.heldNow,
      `Deposits held differ: dashboard ${metrics.money.depositsHeld}, finance ${summary.deposits.heldNow}.`,
    );
    check(
      metrics.money.pendingPayments === summary.outstanding.total,
      `Outstanding differs: dashboard ${metrics.money.pendingPayments}, finance ${summary.outstanding.total}.`,
    );
  }
  check(
    financial.summary.collections.total === summary.collections.total,
    'The financial report and the finance summary disagree on collections.',
  );
  // Every deposit movement of this business falls inside the range, so the three must add up.
  const held =
    Number(summary.deposits.collected) -
    Number(summary.deposits.deducted) -
    Number(summary.deposits.refunded);
  check(
    Math.abs(held - Number(summary.deposits.heldNow)) < 0.005,
    `Deposits do not reconcile: collected − deducted − refunded = ${held.toFixed(2)}, held ${summary.deposits.heldNow}.`,
  );
  const liability = trial.accounts.find(
    (account) => account.type === 'LIABILITY' && /deposit/i.test(account.name),
  );
  if (liability) {
    check(
      Number(liability.balance) === Number(summary.deposits.heldNow),
      `The ledger's deposit liability (${liability.balance}) differs from deposits held (${summary.deposits.heldNow}).`,
    );
  }
  return { problems };
}
