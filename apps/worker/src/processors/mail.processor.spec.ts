import { MAIL_JOBS } from '@rentflow/types';
import { describe, expect, it, vi } from 'vitest';
import { processMailJob, type MailTransport } from './mail.processor.js';

const message = {
  to: 'person@example.test',
  subject: 'Subject',
  text: 'Plain body',
  html: '<p>HTML body</p>',
};
const FROM = 'RentFlow <no-reply@rentflow.local>';

describe('processMailJob', () => {
  it('sends the message with the configured sender', async () => {
    const transport: MailTransport = { sendMail: vi.fn(async () => ({ messageId: '<1@test>' })) };
    const result = await processMailJob(
      { id: '1', name: MAIL_JOBS.send, data: message },
      transport,
      FROM,
    );
    expect(transport.sendMail).toHaveBeenCalledWith({ from: FROM, ...message });
    expect(result).toEqual({ messageId: '<1@test>' });
  });

  it('rethrows a delivery failure so the job is retried', async () => {
    const transport: MailTransport = {
      sendMail: vi.fn(async () => {
        throw new Error('connection refused');
      }),
    };
    await expect(
      processMailJob({ name: MAIL_JOBS.send, data: message }, transport, FROM),
    ).rejects.toThrow('connection refused');
  });

  it('rejects an unknown job name without sending', async () => {
    const transport: MailTransport = { sendMail: vi.fn() };
    await expect(processMailJob({ name: 'other', data: message }, transport, FROM)).rejects.toThrow(
      'Unknown mail job',
    );
    expect(transport.sendMail).not.toHaveBeenCalled();
  });

  it('rejects a job with missing fields without sending', async () => {
    const transport: MailTransport = { sendMail: vi.fn() };
    await expect(
      processMailJob({ name: MAIL_JOBS.send, data: { ...message, to: '' } }, transport, FROM),
    ).rejects.toThrow('missing');
    expect(transport.sendMail).not.toHaveBeenCalled();
  });
});
