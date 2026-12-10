import { BOOKING_STATUSES } from '@rentflow/types';
import { describe, expect, it } from 'vitest';
import {
  actionsFor,
  canReschedule,
  canTransition,
  isClosed,
  releasesUnits,
} from './booking-state.js';

describe('booking status rules', () => {
  it('lets a pending booking be confirmed, rejected, cancelled, or expire', () => {
    for (const to of ['CONFIRMED', 'REJECTED', 'CANCELLED', 'EXPIRED'] as const) {
      expect(canTransition('PENDING', to)).toBe(true);
    }
    expect(canTransition('PENDING', 'NO_SHOW')).toBe(false);
    expect(canTransition('PENDING', 'COMPLETED')).toBe(false);
  });

  it('lets a confirmed booking be cancelled, checked out, or marked a no-show', () => {
    expect(canTransition('CONFIRMED', 'CANCELLED')).toBe(true);
    expect(canTransition('CONFIRMED', 'CHECKED_OUT')).toBe(true);
    expect(canTransition('CONFIRMED', 'NO_SHOW')).toBe(true);
    expect(canTransition('CONFIRMED', 'REJECTED')).toBe(false);
    expect(canTransition('CONFIRMED', 'PENDING')).toBe(false);
  });

  it('allows nothing after a booking is closed', () => {
    for (const from of ['COMPLETED', 'CANCELLED', 'REJECTED', 'EXPIRED', 'NO_SHOW'] as const) {
      expect(isClosed(from)).toBe(true);
      for (const to of BOOKING_STATUSES) expect(canTransition(from, to)).toBe(false);
    }
  });

  it('releases units exactly when a booking stops needing them', () => {
    expect(BOOKING_STATUSES.filter(releasesUnits)).toEqual([
      'COMPLETED',
      'CANCELLED',
      'REJECTED',
      'EXPIRED',
      'NO_SHOW',
    ]);
  });

  it('offers only actions the status allows', () => {
    expect(actionsFor('PENDING')).toEqual(['confirm', 'reject', 'cancel', 'reschedule']);
    expect(actionsFor('CONFIRMED')).toEqual(['cancel', 'no_show', 'reschedule']);
    expect(actionsFor('CHECKED_OUT')).toEqual([]);
    expect(actionsFor('CANCELLED')).toEqual([]);
    expect(canReschedule('PENDING')).toBe(true);
    expect(canReschedule('CHECKED_OUT')).toBe(false);
  });
});
