import { describe, expect, it } from 'vitest';
import {
  NOTIFICATION_EVENTS,
  defaultTemplate,
  notificationEvent,
  renderTemplate,
  templatePlaceholders,
} from '@rentflow/types';
import { maintenanceCostSchema, workOrderCompleteSchema, workOrderSchema } from './maintenance.js';
import { notificationTemplateSchema } from './notifications.js';

describe('notification catalogue', () => {
  it('lists each event once, with wording that uses only its own names', () => {
    const keys = NOTIFICATION_EVENTS.map((event) => event.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const event of NOTIFICATION_EVENTS) {
      for (const channel of event.channels) {
        const wording = defaultTemplate(event, channel);
        expect(wording.subject.length, event.key).toBeGreaterThan(0);
        const used = templatePlaceholders(`${wording.subject} ${wording.body}`);
        expect(
          used.filter((name) => !event.variables.includes(name)),
          `${event.key} ${channel}`,
        ).toEqual([]);
      }
      expect(event.defaultChannels.every((channel) => event.channels.includes(channel))).toBe(true);
    }
  });

  it('never sends text messages unless a business asks, and never to staff', () => {
    for (const event of NOTIFICATION_EVENTS) {
      expect(event.defaultChannels, event.key).not.toContain('SMS');
      if (event.audience === 'STAFF') expect(event.channels, event.key).not.toContain('SMS');
    }
    expect(notificationEvent('nope')).toBeUndefined();
  });
});

describe('templates', () => {
  it('finds each name once', () => {
    expect(templatePlaceholders('Hi {{ name }}, {{name}} and {{reference}} {name} {{9x}}')).toEqual(
      ['name', 'reference'],
    );
  });

  it('fills names in, leaves unknown ones empty, and does not fill twice', () => {
    expect(
      renderTemplate('Hi {{name}}, booking {{ reference }}{{gone}}.', {
        name: '{{reference}}',
        reference: 'BK-1',
      }),
    ).toBe('Hi {{reference}}, booking BK-1.');
  });
});

describe('notification and maintenance input', () => {
  const issues = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
    result.success ? [] : result.error!.issues.map((issue) => issue.path.join('.'));

  it('accepts own wording only with names the notification has, on a channel it uses', () => {
    const base = {
      event: 'booking.confirmed',
      channel: 'EMAIL',
      subject: 'Hi {{customerName}}',
      body: 'Booking {{reference}}',
    };
    expect(issues(notificationTemplateSchema.safeParse(base))).toEqual([]);
    expect(issues(notificationTemplateSchema.safeParse({ ...base, body: '{{password}}' }))).toEqual(
      ['body'],
    );
    expect(
      issues(
        notificationTemplateSchema.safeParse({
          ...base,
          event: 'maintenance.assigned',
          channel: 'SMS',
          subject: 'x',
          body: 'y',
        }),
      ),
    ).toEqual(['channel']);
    expect(
      issues(
        notificationTemplateSchema.safeParse({ ...base, channel: 'SMS', body: 'x'.repeat(321) }),
      ),
    ).toEqual(['body']);
    expect(issues(notificationTemplateSchema.safeParse({ ...base, event: 'made.up' }))).toEqual([
      'event',
    ]);
  });

  it('wants exactly one unit and an end after the start for a work order', () => {
    const id = '01939a2c-7c1e-7000-8000-000000000001';
    const base = {
      title: 'Service',
      plannedStart: '2027-04-05T09:00:00+08:00',
      plannedEnd: '2027-04-06T09:00:00+08:00',
    };
    const parsed = workOrderSchema.safeParse({ ...base, assetId: id });
    expect(parsed.success && parsed.data).toMatchObject({ outOfService: true, priority: 'NORMAL' });
    expect(issues(workOrderSchema.safeParse(base))).toContain('assetId');
    expect(issues(workOrderSchema.safeParse({ ...base, assetId: id, resourceId: id }))).toContain(
      'assetId',
    );
    expect(
      issues(workOrderSchema.safeParse({ ...base, assetId: id, plannedEnd: base.plannedStart })),
    ).toContain('plannedEnd');
    expect(issues(workOrderCompleteSchema.safeParse({ outcome: 'SOLD', workDone: 'x' }))).toEqual([
      'outcome',
    ]);
    expect(
      issues(
        maintenanceCostSchema.safeParse({ type: 'PARTS', description: 'Pads', amount: '12.345' }),
      ),
    ).toEqual(['amount']);
    expect(
      issues(
        maintenanceCostSchema.safeParse({ type: 'PARTS', description: 'Pads', amount: '12.34' }),
      ),
    ).toEqual([]);
  });
});
