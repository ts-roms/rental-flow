import { describe, expect, it } from 'vitest';
import { createLogger } from '@rentflow/config/logger';
import {
  dueOccurrence,
  localDay,
  localHour,
  moneyText,
  renderNotificationEmail,
  retryDelaySeconds,
} from '@rentflow/database';
import { processMaintenanceJob } from './maintenance.processor.js';
import { processNotificationJob, smsSender } from './notifications.processor.js';

const logger = createLogger({ service: 'worker-test', level: 'silent' });

describe('delivery helpers', () => {
  it('waits longer after each failed attempt', () => {
    expect([0, 1, 2, 3, 4, 5, 99].map(retryDelaySeconds)).toEqual([
      60, 60, 300, 900, 3600, 3600, 3600,
    ]);
  });

  it('builds an email whose HTML cannot carry markup from the message', () => {
    const mail = renderNotificationEmail({
      to: 'maria@example.test',
      subject: 'Booking BK-1',
      body: 'Hello <b>Maria</b> & co.\n\n\nSecond "paragraph"\nsame paragraph',
      business: 'Harbor <Rentals>',
      url: 'https://app.example.test/x?a=1&b="2"',
    });
    expect(mail.to).toBe('maria@example.test');
    expect(mail.text).toContain('Open: https://app.example.test/x?a=1&b="2"');
    expect(mail.text).toContain('Sent by Harbor <Rentals> through RentFlow.');
    expect(mail.html).toContain('<p>Hello &lt;b&gt;Maria&lt;/b&gt; &amp; co.</p>');
    expect(mail.html).toContain('<p>Second &quot;paragraph&quot;<br>same paragraph</p>');
    expect(mail.html).toContain('href="https://app.example.test/x?a=1&amp;b=&quot;2&quot;"');
    expect(mail.html).not.toContain('<b>');
    expect(mail.html).not.toContain('<Rentals>');
    const plain = renderNotificationEmail({ ...mail, body: 'One', business: 'B', url: null });
    expect(plain.text).not.toContain('Open:');
    expect(plain.html).not.toContain('<a ');
  });

  it('writes money exactly, with thousands separators', () => {
    expect(moneyText('PHP', '1234567.5')).toBe('PHP 1,234,567.50');
    expect(moneyText('PHP', '0.05')).toBe('PHP 0.05');
    expect(moneyText('USD', '-1500.00')).toBe('USD -1,500.00');
    expect(moneyText('PHP', '999')).toBe('PHP 999.00');
  });

  it('names a due time to the minute', () => {
    const a = dueOccurrence(new Date('2027-03-03T01:00:00Z'));
    expect(a).toBe(dueOccurrence(new Date('2027-03-03T01:00:59Z')));
    expect(a).not.toBe(dueOccurrence(new Date('2027-03-04T01:00:00Z')));
  });
});

describe('calendar days in a business timezone', () => {
  it('finds the local day and a local hour', () => {
    // 17:30 UTC on the 9th is already the 10th in Manila.
    const day = localDay(new Date('2027-07-09T17:30:00Z'), 'Asia/Manila');
    expect(day.toISOString()).toBe('2027-07-10T00:00:00.000Z');
    expect(localHour(day, 9, 'Asia/Manila').toISOString()).toBe('2027-07-10T01:00:00.000Z');
    expect(localDay(new Date('2027-07-09T03:00:00Z'), 'America/New_York').toISOString()).toBe(
      '2027-07-08T00:00:00.000Z',
    );
    expect(localHour(day, 9, 'UTC').toISOString()).toBe('2027-07-10T09:00:00.000Z');
  });
});

describe('worker jobs', () => {
  it('has no text-message sender unless a provider is chosen, and the log one delivers nothing', async () => {
    expect(smsSender('none', logger)).toBeNull();
    const send = smsSender('log', logger)!;
    expect(await send({ to: '0917', text: 'Hello' })).toContain('not delivered');
  });

  it('refuses job names it does not know', async () => {
    const context = { db: {} as never, senders: { email: async () => '', sms: null }, logger };
    await expect(processNotificationJob({ name: 'send-everything' }, context)).rejects.toThrow(
      'Unknown notification job "send-everything"',
    );
    await expect(
      processMaintenanceJob({ name: 'retire-everything' }, {} as never, logger),
    ).rejects.toThrow(/Unknown maintenance job/);
  });
});
