import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  InvalidSignatureError,
  type CheckoutRequest,
  type CheckoutResult,
  type PaymentProvider,
  type ProviderEvent,
  type ProviderRefundRequest,
  type ProviderRefundResult,
} from './payment-provider.js';

export const SANDBOX_SIGNATURE_HEADER = 'x-sandbox-signature';
/** How old a notification may be. Older ones are refused, which limits replays. */
const TOLERANCE_SECONDS = 300;

/** `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">` */
export function signSandboxPayload(secret: string, body: string | Buffer, at = new Date()): string {
  const timestamp = Math.floor(at.getTime() / 1000);
  const digest = createHmac('sha256', secret).update(`${timestamp}.`).update(body).digest('hex');
  return `t=${timestamp},v1=${digest}`;
}

/**
 * A stand-in gateway for development and tests. It moves no money and has no
 * hosted payment page: a payment is settled by sending the signed notification
 * a real gateway would send. It exists so that the whole online path, signature
 * checks and replay handling included, runs without a gateway account.
 */
export class SandboxProvider implements PaymentProvider {
  readonly key = 'sandbox';
  readonly sandbox = true;

  constructor(
    private readonly secret: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  createCheckout(request: CheckoutRequest): Promise<CheckoutResult> {
    void request;
    return Promise.resolve({ providerRef: `sbx_pay_${randomUUID()}`, checkoutUrl: null });
  }

  parseWebhook(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>,
  ): ProviderEvent {
    const header = headers[SANDBOX_SIGNATURE_HEADER];
    const match = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(typeof header === 'string' ? header : '');
    if (!match) throw new InvalidSignatureError('The signature header is missing or malformed');
    const timestamp = Number(match[1]);
    const expected = createHmac('sha256', this.secret)
      .update(`${timestamp}.`)
      .update(rawBody)
      .digest();
    const given = Buffer.from(match[2] ?? '', 'hex');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new InvalidSignatureError();
    }
    if (Math.abs(this.now().getTime() / 1000 - timestamp) > TOLERANCE_SECONDS) {
      throw new InvalidSignatureError('The notification is too old');
    }

    // Only now is the body trusted enough to read.
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
    } catch {
      throw new InvalidSignatureError('The notification is not valid JSON');
    }
    const data = (payload.data ?? {}) as Record<string, unknown>;
    const text = (value: unknown) => (typeof value === 'string' ? value : '');
    const id = text(payload.id);
    const providerRef = text(data.reference);
    if (!id || id.length > 200 || providerRef.length > 200) {
      throw new InvalidSignatureError('The notification has no usable id');
    }
    const type = text(payload.type);
    return {
      id,
      type: type === 'payment.succeeded' || type === 'payment.failed' ? type : 'other',
      providerRef,
      amount: /^\d{1,9}(\.\d{1,2})?$/.test(text(data.amount)) ? text(data.amount) : null,
      currency: text(data.currency) || null,
      reason: text(data.reason).slice(0, 300),
      payload,
    };
  }

  refund(request: ProviderRefundRequest): Promise<ProviderRefundResult> {
    void request;
    return Promise.resolve({ ok: true, providerRef: `sbx_ref_${randomUUID()}`, reason: '' });
  }
}
