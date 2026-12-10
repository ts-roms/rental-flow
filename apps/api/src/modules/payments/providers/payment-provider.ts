/** A notification from a gateway whose signature has been verified. */
export interface ProviderEvent {
  /** The gateway's id for this notification. The same id is processed once. */
  id: string;
  type: 'payment.succeeded' | 'payment.failed' | 'other';
  /** The gateway's id for the payment the notification is about. */
  providerRef: string;
  /** What the gateway says was paid, for checking against the record. */
  amount: string | null;
  currency: string | null;
  reason: string;
  payload: Record<string, unknown>;
}

export interface CheckoutRequest {
  paymentId: string;
  amount: string;
  currency: string;
  description: string;
}

export interface CheckoutResult {
  providerRef: string;
  /** Where the customer pays. Null when the gateway has no hosted page. */
  checkoutUrl: string | null;
}

export interface ProviderRefundRequest {
  refundId: string;
  /** The gateway's id of the payment being paid back. */
  paymentRef: string;
  amount: string;
  currency: string;
}

export interface ProviderRefundResult {
  ok: boolean;
  providerRef: string | null;
  reason: string;
}

/**
 * One payment gateway. Adapters hold no business rules: they translate
 * between the gateway and these few shapes, and verify what the gateway sends.
 * Card details never pass through here; the customer enters them on the
 * gateway's own page.
 */
export interface PaymentProvider {
  readonly key: string;
  /** True for a stand-in that moves no money. */
  readonly sandbox: boolean;
  createCheckout(request: CheckoutRequest): Promise<CheckoutResult>;
  /**
   * Verifies the signature over the exact bytes received and reads the event.
   * Throws `InvalidSignatureError` when it does not verify.
   */
  parseWebhook(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>,
  ): ProviderEvent;
  refund(request: ProviderRefundRequest): Promise<ProviderRefundResult>;
}

export class InvalidSignatureError extends Error {
  constructor(message = 'The signature does not verify') {
    super(message);
    this.name = 'InvalidSignatureError';
  }
}
