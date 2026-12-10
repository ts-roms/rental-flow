import { describe, expect, it } from 'vitest';
import { InvalidSignatureError } from './payment-provider.js';
import {
  SANDBOX_SIGNATURE_HEADER,
  SandboxProvider,
  signSandboxPayload,
} from './sandbox.provider.js';

const SECRET = 'unit-test-webhook-secret-0123456789abcdef';
const NOW = new Date('2026-12-09T08:00:00Z');
const provider = new SandboxProvider(SECRET, () => NOW);
const body = JSON.stringify({
  id: 'evt_1',
  type: 'payment.succeeded',
  data: { reference: 'sbx_pay_1', amount: '1500.00', currency: 'PHP' },
});
const parse = (raw: string, signature: string | undefined) =>
  provider.parseWebhook(Buffer.from(raw), { [SANDBOX_SIGNATURE_HEADER]: signature });

describe('sandbox gateway notifications', () => {
  it('reads a notification signed with the shared secret', () => {
    expect(parse(body, signSandboxPayload(SECRET, body, NOW))).toMatchObject({
      id: 'evt_1',
      type: 'payment.succeeded',
      providerRef: 'sbx_pay_1',
      amount: '1500.00',
      currency: 'PHP',
    });
  });

  it('refuses a missing, malformed, or wrong signature', () => {
    for (const signature of [
      undefined,
      '',
      'v1=abc',
      signSandboxPayload('another-secret-another-secret-0123', body, NOW),
      signSandboxPayload(SECRET, body, NOW).replace(/.$/, (last) => (last === '0' ? '1' : '0')),
    ]) {
      expect(() => parse(body, signature)).toThrow(InvalidSignatureError);
    }
  });

  it('refuses a body that was changed after signing', () => {
    const signature = signSandboxPayload(SECRET, body, NOW);
    expect(() => parse(body.replace('1500.00', '1.00'), signature)).toThrow(InvalidSignatureError);
    // Even a change that leaves the JSON equal: the signature covers the bytes.
    expect(() => parse(`${body} `, signature)).toThrow(InvalidSignatureError);
  });

  it('refuses a notification outside the time window, however well signed', () => {
    const old = new Date(NOW.getTime() - 6 * 60_000);
    expect(() => parse(body, signSandboxPayload(SECRET, body, old))).toThrow('too old');
    const recent = new Date(NOW.getTime() - 4 * 60_000);
    expect(parse(body, signSandboxPayload(SECRET, body, recent)).id).toBe('evt_1');
  });

  it('treats unknown event types and bad amounts as nothing to act on', () => {
    const other = JSON.stringify({ id: 'evt_2', type: 'payout.created', data: { amount: '1e9' } });
    expect(parse(other, signSandboxPayload(SECRET, other, NOW))).toMatchObject({
      type: 'other',
      amount: null,
      providerRef: '',
    });
    const noId = JSON.stringify({ type: 'payment.succeeded', data: {} });
    expect(() => parse(noId, signSandboxPayload(SECRET, noId, NOW))).toThrow(InvalidSignatureError);
  });
});
