import { Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import { PaymentErrorCodes } from '@rentflow/types';
import { PlatformPrismaService } from '../../../common/database/platform-prisma.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { notFound } from '../../catalog/application/catalog.support.js';
import { InvalidSignatureError } from '../providers/payment-provider.js';
import { PaymentProviders } from '../providers/payment-providers.js';
import { PaymentsService } from './payments.service.js';

export interface WebhookReceipt {
  received: true;
  outcome: 'PROCESSED' | 'IGNORED' | 'FAILED' | 'DUPLICATE';
}

/**
 * Takes in gateway notifications. A notification is believed only after its
 * signature verifies, is recorded once by the gateway's own event id, and its
 * tenant is found from the payment it names, never from anything it claims.
 */
@Injectable()
export class PaymentWebhooksService {
  constructor(
    private readonly platform: PlatformPrismaService,
    private readonly providers: PaymentProviders,
    private readonly payments: PaymentsService,
    private readonly audit: AuditService,
  ) {}

  async receive(
    providerKey: string,
    rawBody: Buffer | undefined,
    headers: Record<string, string | string[] | undefined>,
  ): Promise<WebhookReceipt> {
    const provider = this.providers.byKey(providerKey);
    if (!provider) throw notFound('payment gateway');

    let event;
    try {
      event = provider.parseWebhook(rawBody ?? Buffer.alloc(0), headers);
    } catch (error) {
      if (!(error instanceof InvalidSignatureError)) throw error;
      await this.audit.securityEvent({
        type: 'payment.webhook_rejected',
        metadata: { provider: providerKey, reason: error.message },
      });
      throw new AppException(
        401,
        PaymentErrorCodes.INVALID_SIGNATURE,
        'The notification could not be verified.',
      );
    }

    const db = this.platform.client;
    const where = { provider_eventId: { provider: provider.key, eventId: event.id } };
    try {
      await db.webhookEvent.create({
        data: {
          provider: provider.key,
          eventId: event.id,
          type: event.type,
          payload: event.payload as Prisma.InputJsonObject,
        },
      });
    } catch (error) {
      if ((error as { code?: string } | null)?.code !== 'P2002') throw error;
      const earlier = await db.webhookEvent.findUnique({ where });
      // Seen and dealt with: gateways send the same notification again, and
      // doing it again must change nothing. One that was received but never
      // finished is taken up again below.
      if (earlier?.processedAt) return { received: true, outcome: 'DUPLICATE' };
    }

    let result: { outcome: 'PROCESSED' | 'IGNORED' | 'FAILED'; detail: string };
    let tenantId: string | null = null;
    if (event.type === 'other' || !event.providerRef) {
      result = { outcome: 'IGNORED', detail: 'Nothing to act on' };
    } else {
      const payment = await db.payment.findUnique({
        where: { provider_providerRef: { provider: provider.key, providerRef: event.providerRef } },
        select: { id: true, tenantId: true },
      });
      if (!payment) {
        result = { outcome: 'IGNORED', detail: 'Unknown payment' };
      } else {
        tenantId = payment.tenantId;
        // If this throws, the event stays unfinished and the gateway's retry
        // picks it up; settling is safe to repeat.
        result = await this.payments.settleFromGateway(payment.tenantId, payment.id, {
          ok: event.type === 'payment.succeeded',
          amount: event.amount,
          currency: event.currency,
          reason: event.reason,
        });
      }
    }

    await db.webhookEvent.update({
      where,
      data: { tenantId, outcome: result.outcome, detail: result.detail, processedAt: new Date() },
    });
    if (result.outcome === 'FAILED') {
      await this.audit.securityEvent({
        type: 'payment.webhook_mismatch',
        tenantId,
        metadata: { provider: provider.key, eventId: event.id, detail: result.detail },
      });
    }
    return { received: true, outcome: result.outcome };
  }
}
