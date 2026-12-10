import type { BookingAction, BookingStatus } from '@rentflow/types';

/**
 * Which status may follow which. CHECKED_OUT and COMPLETED are reached by the
 * rental desk (Phase 7); they are listed so the table is the whole truth.
 */
const NEXT: Record<BookingStatus, readonly BookingStatus[]> = {
  DRAFT: ['PENDING', 'CONFIRMED', 'CANCELLED'],
  PENDING: ['CONFIRMED', 'REJECTED', 'CANCELLED', 'EXPIRED'],
  CONFIRMED: ['CHECKED_OUT', 'CANCELLED', 'NO_SHOW'],
  CHECKED_OUT: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
  REJECTED: [],
  EXPIRED: [],
  NO_SHOW: [],
};

export const canTransition = (from: BookingStatus, to: BookingStatus): boolean =>
  NEXT[from].includes(to);

/** Statuses that give the booking's units back. */
const RELEASING: readonly BookingStatus[] = [
  'CANCELLED',
  'REJECTED',
  'EXPIRED',
  'NO_SHOW',
  'COMPLETED',
];
export const releasesUnits = (status: BookingStatus): boolean => RELEASING.includes(status);

/** Statuses after which nothing more happens to a booking. */
export const isClosed = (status: BookingStatus): boolean => NEXT[status].length === 0;

/** A booking's period can be changed only before the rental has started. */
export const canReschedule = (status: BookingStatus): boolean =>
  status === 'PENDING' || status === 'CONFIRMED';

export function actionsFor(status: BookingStatus): BookingAction[] {
  switch (status) {
    case 'PENDING':
      return ['confirm', 'reject', 'cancel', 'reschedule'];
    case 'CONFIRMED':
      return ['cancel', 'no_show', 'reschedule'];
    default:
      return [];
  }
}
