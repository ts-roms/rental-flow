import { describe, expect, it } from 'vitest';
import {
  bookingReference,
  daySlots,
  overlaps,
  peakUsage,
  scheduleIssues,
  shiftLocalDays,
} from './availability.js';

const HOUR = 3_600_000;
const span = (start: number, end: number, quantity = 1) => ({
  start: start * HOUR,
  end: end * HOUR,
  quantity,
});
const TZ = 'Asia/Manila';
/** A Manila wall-clock time. 1 March 2027 is a Monday. */
const at = (date: string, time: string) => new Date(`${date}T${time}:00+08:00`);

describe('overlaps', () => {
  it('treats back-to-back periods as not overlapping', () => {
    expect(overlaps(span(8, 10), span(10, 12))).toBe(false);
    expect(overlaps(span(8, 10), span(9, 12))).toBe(true);
    expect(overlaps(span(8, 12), span(9, 10))).toBe(true);
  });
});

describe('peakUsage', () => {
  it('is zero with nothing booked', () => {
    expect(peakUsage([], span(0, 24))).toBe(0);
  });

  it('adds up only what is in use at the same moment', () => {
    // 3 units 8–10 and 4 units 10–12 never coincide.
    expect(peakUsage([span(8, 10, 3), span(10, 12, 4)], span(0, 24))).toBe(4);
    // 3 units 8–11 and 4 units 10–12 coincide from 10 to 11.
    expect(peakUsage([span(8, 11, 3), span(10, 12, 4)], span(0, 24))).toBe(7);
  });

  it('counts an allocation that began before the window', () => {
    expect(peakUsage([span(0, 9, 5)], span(8, 12))).toBe(5);
  });

  it('ignores allocations outside the window', () => {
    expect(peakUsage([span(0, 8, 5), span(12, 14, 6)], span(8, 12))).toBe(0);
  });

  it('finds a peak that falls in the middle of the window', () => {
    const peak = peakUsage(
      [span(1, 5, 2), span(3, 9, 2), span(4, 6, 2), span(8, 10, 1)],
      span(0, 12),
    );
    expect(peak).toBe(6);
  });
});

describe('scheduleIssues', () => {
  const weekdays = [0, 1, 2, 3, 4].map((dayOfWeek) => ({
    dayOfWeek,
    opensMinute: 8 * 60,
    closesMinute: 22 * 60,
    slotMinutes: 60,
  }));

  it('has nothing to say when the resource keeps no opening times', () => {
    expect(scheduleIssues([], at('2027-03-01', '03:00'), at('2027-03-01', '04:10'), TZ)).toEqual(
      [],
    );
  });

  it('accepts whole slots inside the opening window', () => {
    expect(
      scheduleIssues(weekdays, at('2027-03-01', '08:00'), at('2027-03-01', '10:00'), TZ),
    ).toEqual([]);
    expect(
      scheduleIssues(weekdays, at('2027-03-01', '21:00'), at('2027-03-01', '22:00'), TZ),
    ).toEqual([]);
  });

  it('refuses a day the resource is closed', () => {
    // 6 March 2027 is a Saturday.
    expect(
      scheduleIssues(weekdays, at('2027-03-06', '09:00'), at('2027-03-06', '10:00'), TZ),
    ).toEqual(['It is not open on this day.']);
  });

  it('refuses times outside the opening window and says when it is open', () => {
    expect(
      scheduleIssues(weekdays, at('2027-03-01', '07:00'), at('2027-03-01', '09:00'), TZ),
    ).toEqual(['It is open 08:00 to 22:00 on this day.']);
    expect(
      scheduleIssues(weekdays, at('2027-03-01', '21:00'), at('2027-03-01', '23:00'), TZ),
    ).toEqual(['It is open 08:00 to 22:00 on this day.']);
  });

  it('refuses a start off the slot boundary and a length that is not whole slots', () => {
    expect(
      scheduleIssues(weekdays, at('2027-03-01', '08:30'), at('2027-03-01', '09:30'), TZ),
    ).toEqual(['Bookings start every 60 minutes from 08:00.']);
    expect(
      scheduleIssues(weekdays, at('2027-03-01', '09:00'), at('2027-03-01', '10:30'), TZ),
    ).toEqual(['Bookings are made in slots of 60 minutes.']);
  });

  it('refuses a period that runs into another day', () => {
    expect(
      scheduleIssues(weekdays, at('2027-03-01', '20:00'), at('2027-03-02', '09:00'), TZ),
    ).toEqual(['This can only be booked within one day at a time.']);
  });

  it('accepts an end at midnight for a window that closes at 24:00', () => {
    const late = [{ dayOfWeek: 0, opensMinute: 18 * 60, closesMinute: 1440, slotMinutes: 60 }];
    expect(scheduleIssues(late, at('2027-03-01', '22:00'), at('2027-03-02', '00:00'), TZ)).toEqual(
      [],
    );
  });

  it('uses the branch timezone, not UTC, to decide the day', () => {
    // 07:00 Monday in Manila is still Sunday in UTC.
    expect(
      scheduleIssues(
        [{ dayOfWeek: 0, opensMinute: 6 * 60, closesMinute: 12 * 60, slotMinutes: 60 }],
        at('2027-03-01', '07:00'),
        at('2027-03-01', '08:00'),
        TZ,
      ),
    ).toEqual([]);
  });
});

describe('daySlots', () => {
  it('lists every whole slot of each window in time order', () => {
    const slots = daySlots(
      [
        { opensMinute: 13 * 60, closesMinute: 15 * 60, slotMinutes: 60 },
        { opensMinute: 8 * 60, closesMinute: 9 * 60 + 30, slotMinutes: 30 },
      ],
      '2027-03-01',
      TZ,
    );
    expect(slots.map((slot) => new Date(slot.start).toISOString())).toEqual([
      '2027-03-01T00:00:00.000Z',
      '2027-03-01T00:30:00.000Z',
      '2027-03-01T01:00:00.000Z',
      '2027-03-01T05:00:00.000Z',
      '2027-03-01T06:00:00.000Z',
    ]);
    expect(slots[0]!.end - slots[0]!.start).toBe(30 * 60_000);
  });

  it('drops a last slot that would not fit', () => {
    expect(
      daySlots([{ opensMinute: 480, closesMinute: 570, slotMinutes: 60 }], '2027-03-01', TZ),
    ).toHaveLength(1);
  });
});

describe('shiftLocalDays', () => {
  it('keeps the wall-clock time', () => {
    expect(shiftLocalDays(at('2027-03-01', '09:30'), 7, TZ).toISOString()).toBe(
      at('2027-03-08', '09:30').toISOString(),
    );
  });

  it('keeps the wall-clock time across a clock change', () => {
    // New York moves its clocks forward on 14 March 2027.
    const before = new Date('2027-03-13T09:00:00-05:00');
    expect(shiftLocalDays(before, 1, 'America/New_York').toISOString()).toBe(
      new Date('2027-03-14T09:00:00-04:00').toISOString(),
    );
  });
});

describe('bookingReference', () => {
  it('is BK- followed by six unambiguous characters', () => {
    const reference = bookingReference(new Uint8Array([0, 31, 32, 63, 200, 255]));
    expect(reference).toMatch(/^BK-[2-9A-HJ-NP-Z]{6}$/);
    expect(reference).toBe('BK-2Z2ZAZ');
  });
});
